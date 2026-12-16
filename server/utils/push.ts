import { createError } from 'h3'
import { PUSH_ID_KEY, PUSH_KIND, PUSH_LIMITS, emptyPushCounts, readPushAudience, readPushPayload, replyPushPayload, type PushAudience, type PushCounts, type PushEvent, type PushInstallInput, type PushStatus } from '#shared/push'
import { checkApnsKey, sendApnsBatch, type ApnsKey } from './apns'
import { enqueueJob } from './jobs'
import { MASTER, useParse, type ParseObject } from './parse'
import { runExclusive, useRedis } from './redis'
import { readCredential, storeCredential } from './secrets'

// App push notifications (docs/PUSH.md). A project stores its APNs token key (sealed) on itself (`push`); its app
// registers each install with the public key (PushInstall: a random id the app made, the token Apple gave it, the
// platform and build, nothing personal); an operator sends a Push to all of them or some, now or later (the `push.send`
// job). An install registered with the person's identity token is tied to them (`userId`, their externalId), and the
// team's replies to that person are pushed to it (`pushReplyToUser`).
// The app reports what happened to notifications, HelpBites' pushes (opened, with the push's id) and its own local
// ones (any kind and detail), and those are counted like pricing tables' numbers: into Redis on the way in, then into one
// PushStat row per project, day, kind, detail and action when someone reads them. `installs` on a row is a HyperLogLog
// estimate of the different installs that day.

type StoredKey = { keyId: string, teamId: string, bundleId: string, keySealed: string, updatedAt: string }
export type PushSettings = { configured: boolean, keyId: string, teamId: string, bundleId: string, updatedAt: string | null }

const KEY_ID_RE = /^[A-Z0-9]{10}$/
const BUNDLE_RE = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/

const storedKey = (project: ParseObject) => (project.get('push') || null) as StoredKey | null

export function serializePushSettings(project: ParseObject): PushSettings {
  const row = storedKey(project)
  return { configured: Boolean(row?.keySealed), keyId: row?.keyId || '', teamId: row?.teamId || '', bundleId: row?.bundleId || '', updatedAt: row?.updatedAt || null }
}

/** Saves the key id, team id, bundle id and, when sent, the .p8 key. The key is never returned; leave it out to keep the stored one. */
export async function savePushSettings(project: ParseObject, body: Record<string, unknown>): Promise<PushSettings> {
  const current = storedKey(project)
  const keyId = String(body.keyId ?? current?.keyId ?? '').trim().toUpperCase()
  const teamId = String(body.teamId ?? current?.teamId ?? '').trim().toUpperCase()
  const bundleId = String(body.bundleId ?? current?.bundleId ?? '').trim()
  if (!KEY_ID_RE.test(keyId)) throw createError({ statusCode: 400, statusMessage: 'keyId is the 10-character Key ID Apple shows beside the key' })
  if (!KEY_ID_RE.test(teamId)) throw createError({ statusCode: 400, statusMessage: 'teamId is your 10-character Apple team ID' })
  if (!BUNDLE_RE.test(bundleId) || bundleId.length > 155) throw createError({ statusCode: 400, statusMessage: 'bundleId is the app\'s bundle identifier, such as com.example.app' })
  let keySealed = current?.keySealed || ''
  if (typeof body.key === 'string' && body.key.trim()) {
    const pem = body.key.trim().replace(/\\n/g, '\n')
    const problem = checkApnsKey(pem)
    if (problem) throw createError({ statusCode: 400, statusMessage: problem })
    keySealed = storeCredential(pem)
  }
  if (!keySealed) throw createError({ statusCode: 400, statusMessage: 'Paste the APNs key (.p8) too' })
  project.set('push', { keyId, teamId, bundleId, keySealed, updatedAt: new Date().toISOString() } satisfies StoredKey)
  await project.save(null, MASTER)
  return serializePushSettings(project)
}

export async function forgetPushSettings(project: ParseObject): Promise<void> {
  project.unset('push')
  await project.save(null, MASTER)
}

function projectApnsKey(project: ParseObject): ApnsKey | null {
  const row = storedKey(project)
  if (!row?.keySealed) return null
  return { keyId: row.keyId, teamId: row.teamId, bundleId: row.bundleId, key: readCredential(row.keySealed) }
}

// ---- installs ---------------------------------------------------------------------------

/**
 * Saves an install, or updates it (a new token, a new version). A token that moved to a new install id leaves the old row.
 * `userId` ties it to the person signed in on it (their externalId), whose replies then come to it; `''` unties it.
 */
export async function registerPushInstall(project: ParseObject, input: PushInstallInput, userId = ''): Promise<{ created: boolean }> {
  const Parse = useParse()
  const projectId = project.id || ''
  const query = () => new Parse.Query('PushInstall').equalTo('projectId', projectId)
  const [mine, moved] = await Promise.all([
    query().equalTo('install', input.install).first(MASTER),
    query().equalTo('token', input.token).notEqualTo('install', input.install).limit(10).find(MASTER)
  ])
  if (moved.length) await Parse.Object.destroyAll(moved, MASTER)
  const row = mine || new (Parse.Object.extend('PushInstall'))() as ParseObject
  row.set({ project: Parse.Object.extend('Project').createWithoutData(projectId), projectId, ...input, lastSeenAt: new Date() })
  if (userId) row.set('userId', userId)
  else row.unset('userId')
  await row.save(null, MASTER)
  return { created: !mine }
}

/** The person is erased: their installs stay (the app's own pushes still reach them), tied to nobody. */
export async function untiePushInstalls(project: ParseObject, userId: string): Promise<void> {
  const rows = await new (useParse()).Query('PushInstall').equalTo('projectId', project.id || '').equalTo('userId', userId).limit(100).find(MASTER)
  for (const row of rows) row.unset('userId')
  if (rows.length) await useParse().Object.saveAll(rows, MASTER)
}

/**
 * The team (or its assistant) answered a person: a push to each install tied to them, so a guest with no address learns
 * of it too. Advisory like the mail beside it: never throws, and an install Apple says is gone is forgotten.
 */
export async function pushReplyToUser(opts: { project: ParseObject, conversation: ParseObject, endUser: ParseObject, message: ParseObject }): Promise<number> {
  try {
    const key = projectApnsKey(opts.project)
    const userId = String(opts.endUser.get('externalId') || '')
    if (!key || !userId) return 0
    const Parse = useParse()
    const installs = await new Parse.Query('PushInstall').equalTo('projectId', opts.project.id || '').equalTo('userId', userId).limit(20).find(MASTER)
    if (!installs.length) return 0
    const sender = String(opts.message.get('senderName') || opts.project.get('fromName') || opts.project.get('name') || '')
    const payload = replyPushPayload({ conversationId: opts.conversation.id || '', sender, body: String(opts.message.get('body') || '') })
    const results = await sendApnsBatch(key, installs.map(i => ({ token: String(i.get('token') || ''), sandbox: i.get('sandbox') === true })), payload)
    const gone = installs.filter((_, i) => results[i]?.status === 'unregistered')
    if (gone.length) await Parse.Object.destroyAll(gone, MASTER).catch(() => {})
    return results.filter(r => r.status === 'sent').length
  } catch (error) {
    console.warn('[push] reply push not sent:', (error as Error).message)
    return 0
  }
}

export async function forgetPushInstall(project: ParseObject, install: string): Promise<boolean> {
  const rows = await new (useParse()).Query('PushInstall').equalTo('projectId', project.id || '').equalTo('install', install).limit(10).find(MASTER)
  if (rows.length) await useParse().Object.destroyAll(rows, MASTER)
  return rows.length > 0
}

export type PushInstallGroup = { platform: string, appVersion: string, sandbox: boolean, count: number }

/** The installs by platform, version and build kind: what the compose form counts its audience from. */
export async function pushInstallGroups(project: ParseObject): Promise<PushInstallGroup[]> {
  const rows = await new (useParse()).Query('PushInstall').aggregate([
    { $match: { projectId: project.id || '', broadcasts: { $ne: false } } },
    { $group: { _id: { platform: '$platform', appVersion: '$appVersion', sandbox: '$sandbox' }, n: { $sum: 1 } } }
  ], MASTER) as Array<{ objectId: { platform?: string, appVersion?: string, sandbox?: boolean }, n: number }>
  return rows.map(r => ({ platform: String(r.objectId?.platform || ''), appVersion: String(r.objectId?.appVersion || ''), sandbox: r.objectId?.sandbox === true, count: Number(r.n) || 0 }))
    .sort((a, b) => b.count - a.count)
}

// ---- pushes -----------------------------------------------------------------------------

export type PushItem = {
  id: string
  title: string
  body: string
  payload: Record<string, unknown>
  audience: PushAudience
  status: PushStatus
  sendAt: string | null
  sentAt: string | null
  createdAt: string | null
  counts: PushCounts
  /** Why devices failed, by APNs' reason. */
  reasons: Record<string, number>
  error: string
  /** Taps reported by the app: in all, and installs (each counted once a day). */
  opened: { count: number, installs: number }
  /** Opened installs over accepted devices, 0 to 1; null before any was accepted. */
  openRate: number | null
}

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : null)

export function serializePush(row: ParseObject, opened = { count: 0, installs: 0 }): PushItem {
  const counts = { ...emptyPushCounts(), ...(row.get('counts') || {}) } as PushCounts
  return {
    id: row.id || '',
    title: String(row.get('title') || ''),
    body: String(row.get('body') || ''),
    payload: row.get('payload') || {},
    audience: readPushAudience(row.get('audience')).audience,
    status: (row.get('status') || 'scheduled') as PushStatus,
    sendAt: iso(row.get('sendAt')),
    sentAt: iso(row.get('sentAt')),
    createdAt: iso(row.createdAt),
    counts,
    reasons: row.get('reasons') || {},
    error: String(row.get('error') || ''),
    opened,
    openRate: counts.accepted ? Math.min(1, opened.installs / counts.accepted) : null
  }
}

/** The project's pushes, newest first, with the opens the app reported for each. */
export async function listPushes(project: ParseObject, limit = 100): Promise<PushItem[]> {
  await flushPushStats().catch(() => 0)
  const rows = await new (useParse()).Query('Push').equalTo('project', project).descending('createdAt').limit(Math.min(Math.max(limit, 1), 200)).find(MASTER)
  const opens = await pushOpens(project.id || '', rows.map(r => r.id || ''))
  return rows.map(row => serializePush(row, opens.get(row.id || '')))
}

async function pushOpens(projectId: string, ids: string[]): Promise<Map<string, { count: number, installs: number }>> {
  const out = new Map<string, { count: number, installs: number }>()
  if (!ids.length) return out
  const stats = await new (useParse()).Query('PushStat').equalTo('projectId', projectId).equalTo('kind', PUSH_KIND).containedIn('detail', ids).equalTo('action', 'opened').limit(10_000).find(MASTER)
  for (const row of stats) {
    const id = String(row.get('detail'))
    const now = out.get(id) || { count: 0, installs: 0 }
    out.set(id, { count: now.count + (Number(row.get('count')) || 0), installs: now.installs + (Number(row.get('installs')) || 0) })
  }
  return out
}

/** A new push: checked, saved and queued to go at `sendAt` (now when left out). Needs the project's APNs key. */
export async function createPush(project: ParseObject, workspaceId: string, body: Record<string, unknown>, actorId: string): Promise<ParseObject> {
  if (!serializePushSettings(project).configured) throw createError({ statusCode: 400, statusMessage: 'Add your APNs key in Push settings first' })
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const text = typeof body.body === 'string' ? body.body.trim() : ''
  const errors: string[] = []
  if (!title && !text) errors.push('A push needs a title or a body')
  if (title.length > PUSH_LIMITS.title) errors.push(`title is at most ${PUSH_LIMITS.title} characters`)
  if (text.length > PUSH_LIMITS.body) errors.push(`body is at most ${PUSH_LIMITS.body} characters`)
  const { payload, errors: payloadErrors } = readPushPayload(body.payload)
  const { audience, errors: audienceErrors } = readPushAudience(body.audience)
  errors.push(...payloadErrors, ...audienceErrors)
  let sendAt = new Date()
  if (body.sendAt !== undefined && body.sendAt !== null && body.sendAt !== '') {
    const at = new Date(String(body.sendAt))
    if (Number.isNaN(at.getTime())) errors.push('sendAt must be an ISO date and time')
    else if (at.getTime() > Date.now() + PUSH_LIMITS.scheduleDays * 86_400_000) errors.push(`sendAt is at most ${PUSH_LIMITS.scheduleDays} days ahead`)
    else if (at.getTime() > Date.now()) sendAt = at
  }
  if (errors.length) throw createError({ statusCode: 400, statusMessage: errors.join('; ') })
  const Parse = useParse()
  const row = new (Parse.Object.extend('Push'))() as ParseObject
  row.set({ project, title, body: text, payload, audience, status: 'scheduled', sendAt, counts: emptyPushCounts(), createdBy: actorId })
  await row.save(null, MASTER)
  await enqueueJob('push.send', { pushId: row.id }, { workspaceId, runAt: sendAt, dedupeKey: `push:${row.id}` })
  return row
}

/** Deletes a push: a scheduled one never goes. One that is sending cannot be stopped. */
export async function deletePush(project: ParseObject, id: string): Promise<void> {
  const row = await new (useParse()).Query('Push').equalTo('project', project).get(id, MASTER).catch(() => null)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Push not found' })
  if (row.get('status') === 'sending') throw createError({ statusCode: 409, statusMessage: 'This push is being sent' })
  await row.destroy(MASTER)
}

/** The `push.send` job: sends a scheduled push to every install its audience matches, once. */
export async function runPushSend(pushId: string): Promise<void> {
  const Parse = useParse()
  const row = await new Parse.Query('Push').include('project').get(pushId, MASTER).catch(() => null)
  // Deleted, or already sent (a job that ran out of time is not sent twice).
  if (!row || row.get('status') !== 'scheduled') return
  const project = row.get('project') as ParseObject | undefined
  const key = project ? projectApnsKey(project) : null
  if (!project || !key) {
    row.set({ status: 'failed', error: 'The project has no APNs key' })
    await row.save(null, MASTER)
    return
  }
  row.set('status', 'sending')
  await row.save(null, MASTER)
  const audience = readPushAudience(row.get('audience')).audience
  const payload = { ...(row.get('payload') || {}), aps: { alert: { title: String(row.get('title') || ''), body: String(row.get('body') || '') }, sound: 'default' }, [PUSH_ID_KEY]: row.id }
  const counts = emptyPushCounts()
  const reasons: Record<string, number> = {}
  let after = ''
  try {
    for (;;) {
      const query = new Parse.Query('PushInstall').equalTo('projectId', project.id || '').equalTo('sandbox', audience.sandbox).notEqualTo('broadcasts', false).ascending('objectId').limit(1000)
      if (audience.platform) query.equalTo('platform', audience.platform)
      if (audience.versions.length) query.containedIn('appVersion', audience.versions)
      if (after) query.greaterThan('objectId', after)
      const installs = await query.find(MASTER)
      if (!installs.length) break
      after = installs.at(-1)!.id || ''
      const results = await sendApnsBatch(key, installs.map(i => ({ token: String(i.get('token') || ''), sandbox: i.get('sandbox') === true })), payload)
      const gone: ParseObject[] = []
      results.forEach((result, i) => {
        counts.targeted++
        if (result.status === 'sent') counts.accepted++
        else if (result.status === 'unregistered') { counts.unregistered++; gone.push(installs[i]!) }
        else { counts.failed++; reasons[(result.reason || 'failed').slice(0, 60)] = (reasons[(result.reason || 'failed').slice(0, 60)] || 0) + 1 }
      })
      if (gone.length) await Parse.Object.destroyAll(gone, MASTER).catch(() => {})
      row.set('counts', { ...counts })
      await row.save(null, MASTER).catch(() => {})
      if (installs.length < 1000) break
    }
    row.set({ status: 'sent', sentAt: new Date(), counts, reasons })
  } catch (error) {
    row.set({ status: 'failed', counts, reasons, error: String((error as Error).message || 'Failed').slice(0, 300) })
  }
  await row.save(null, MASTER)
}

// ---- what the app reports ---------------------------------------------------------------

const DIRTY = 'sb:push:dirty'
const KEEP_SECONDS = 40 * 86_400
const member = (projectId: string, day: string) => `${projectId}:${day}`
const hitsKey = (m: string) => `sb:push:hits:${m}`
const installsKey = (m: string, field: string) => `sb:push:uv:${m}:${field}`
const subjectsKey = (m: string) => `sb:push:subjects:${m}`
const fieldOf = (e: Pick<PushEvent, 'kind' | 'detail' | 'action'>) => `${e.kind}\t${e.detail}\t${e.action}`

/**
 * Counts an install's events: a HelpBites push's only when it is one of the project's pushes, a local kind and detail
 * only among the first 200 a project reports a day (a flood of made-up kinds is dropped). Never fails the request.
 */
export async function countPushEvents(project: ParseObject, install: string, events: PushEvent[]): Promise<number> {
  const projectId = project.id || ''
  if (!events.length) return 0
  const pushIds = [...new Set(events.filter(e => e.kind === PUSH_KIND).map(e => e.detail))]
  const known = new Set(pushIds.length ? (await new (useParse()).Query('Push').equalTo('project', project).containedIn('objectId', pushIds).select('objectId').limit(pushIds.length).find(MASTER)).map(r => r.id) : [])
  try {
    const redis = useRedis()
    let counted = 0
    for (const event of events) {
      if (event.kind === PUSH_KIND ? !known.has(event.detail) : !(await localSubjectAllowed(member(projectId, event.day), `${event.kind}\t${event.detail}`))) continue
      const m = member(projectId, event.day)
      const field = fieldOf(event)
      await redis.multi()
        .hincrby(hitsKey(m), field, 1)
        .pfadd(installsKey(m, field), install)
        .expire(hitsKey(m), KEEP_SECONDS)
        .expire(installsKey(m, field), KEEP_SECONDS)
        .sadd(DIRTY, m)
        .exec()
      counted++
    }
    return counted
  } catch (error) {
    console.warn('[push] events not counted:', (error as Error).message)
    return 0
  }
}

async function localSubjectAllowed(m: string, subject: string): Promise<boolean> {
  const redis = useRedis()
  if (await redis.sismember(subjectsKey(m), subject)) return true
  if (await redis.scard(subjectsKey(m)) >= PUSH_LIMITS.subjectsPerDay) return false
  await redis.multi().sadd(subjectsKey(m), subject).expire(subjectsKey(m), KEEP_SECONDS).exec()
  return true
}

/** Moves counts from Redis into PushStat rows, each by one process at a time; a failed write goes back to be tried again. */
export async function flushPushStats(max = 500): Promise<number> {
  const redis = useRedis()
  const members = await redis.spop(DIRTY, max) as string[]
  let written = 0
  for (const m of members) {
    const [projectId = '', day = ''] = m.split(':')
    const done = await runExclusive(`sb:push:flush:${m}`, 60, async () => {
      const temp = `${hitsKey(m)}:flushing`
      let hits: Record<string, string> = {}
      // Renamed first, so what is counted while this runs lands in a fresh key and is not lost.
      if (await redis.exists(hitsKey(m))) {
        await redis.rename(hitsKey(m), temp)
        hits = await redis.hgetall(temp)
      }
      try {
        const Parse = useParse()
        const rows = await new Parse.Query('PushStat').equalTo('projectId', projectId).equalTo('day', day).limit(5000).find(MASTER)
        const byField = new Map(rows.map(row => [fieldOf({ kind: String(row.get('kind')), detail: String(row.get('detail') || ''), action: row.get('action') }), row]))
        const changed: ParseObject[] = []
        for (const [field, value] of Object.entries(hits)) {
          const [kind = '', detail = '', action = ''] = field.split('\t')
          const row = byField.get(field) || new (Parse.Object.extend('PushStat'))() as ParseObject
          const installs = await redis.pfcount(installsKey(m, field))
          row.set({
            project: Parse.Object.extend('Project').createWithoutData(projectId), projectId, day, kind, detail, action,
            count: (Number(row.get('count')) || 0) + (Number(value) || 0),
            // An estimate that only grows within a day; Redis forgetting it never lowers what was saved.
            installs: Math.max(Number(row.get('installs')) || 0, installs)
          })
          changed.push(row)
        }
        if (changed.length) await Parse.Object.saveAll(changed, MASTER)
        await redis.del(temp)
        written += changed.length
      } catch (error) {
        for (const [field, value] of Object.entries(hits)) await redis.hincrby(hitsKey(m), field, Number(value) || 0)
        await redis.del(temp)
        await redis.sadd(DIRTY, m)
        console.warn('[push] stats not saved:', (error as Error).message)
      }
    }, { waitMs: 2000 })
    if (!done.ran) await redis.sadd(DIRTY, m)
  }
  return written
}

export type PushStatRow = { day: string, kind: string, detail: string, action: string, count: number, installs: number }
export type PushNotificationTotals = { kind: string, detail: string, actions: Record<string, { count: number, installs: number }> }

/** What the app reported since a day: every row by day (HelpBites' pushes are kind `push`, detail the push's id), and each local kind and detail in total. */
export async function pushStats(project: ParseObject, since: string): Promise<{ days: PushStatRow[], notifications: PushNotificationTotals[] }> {
  await flushPushStats().catch(() => 0)
  const rows = await new (useParse()).Query('PushStat').equalTo('projectId', project.id || '').greaterThanOrEqualTo('day', since).ascending('day').limit(10_000).find(MASTER)
  const days = rows.map(row => ({ day: String(row.get('day')), kind: String(row.get('kind')), detail: String(row.get('detail') || ''), action: String(row.get('action')), count: Number(row.get('count')) || 0, installs: Number(row.get('installs')) || 0 }))
  const totals = new Map<string, PushNotificationTotals>()
  for (const row of days) {
    if (row.kind === PUSH_KIND) continue
    const key = `${row.kind}\t${row.detail}`
    const entry = totals.get(key) || { kind: row.kind, detail: row.detail, actions: {} }
    const now = entry.actions[row.action] || { count: 0, installs: 0 }
    entry.actions[row.action] = { count: now.count + row.count, installs: now.installs + row.installs }
    totals.set(key, entry)
  }
  return { days, notifications: [...totals.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.detail.localeCompare(b.detail)) }
}
