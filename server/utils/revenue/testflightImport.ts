import { normalizeEmail, readContactInput, type ContactInput } from '#shared/contacts'
import { readTestflightAppIds, type TestflightImport } from '#shared/revenue'
import { MAX_ATTACHMENTS_PER_MESSAGE, MESSAGE_BODY_MAX_LENGTH, MESSAGE_SUBJECT_MAX_LENGTH, clampText, type Attachment } from '#shared/support'
import { ensureEndUser } from '../auth'
import { upsertContacts } from '../contacts'
import { appendEvent, appendMessage, createConversation, readMessageInput } from '../conversations'
import { endUserDisplayName } from '../names'
import { notifyAgentsOfUserMessage } from '../notifications'
import { MASTER, useParse, type ParseObject } from '../parse'
import { runExclusive } from '../redis'
import { credentialsOf } from '../revenue'
import { storeAttachment, storeItemFile } from '../s3'
import { workspaceIsActive } from '../tenancy'
import { projectWorkspaceId } from '../usage'
import { appleToken, parseCredentials } from './apple'
import { ascGet } from './testflight'

// TestFlight into the project, from the App Store source's key, for the apps the operator picked (`appIds`):
//   - every screenshot feedback and crash report becomes a support conversation from the person who sent it, with
//     the device details, the screenshots attached and the crash log linked, so a reply reaches them by email;
//   - every tester with an email becomes a contact (origin testflight, tag testflight). Never subscribed: TestFlight
//     is not consent to marketing email.
// The state lives on the RevenueSource row as `testflightImport` (TestflightState). A first import of an app brings in
// its history without emailing the team; later ones notify as a new message would.

const EVERY_MINUTES = 30
const RUN_BUDGET_MS = 25_000
const PAGE = 50
const MAX_PAGES = 10
const SCREENSHOT_MAX_BYTES = 8 * 1024 * 1024

type Kind = 'feedback' | 'crash'
type Resource = { id: string, type?: string, attributes?: Record<string, any>, relationships?: Record<string, { data?: { id: string, type?: string } | null }> }
type Page = { data: Resource[], included?: Resource[], links?: { next?: string } }

export type TestflightState = {
  appIds: string[]
  /** The newest submission brought in, per app and kind (Apple's createdDate). */
  cursor: Record<string, Partial<Record<Kind, string>>>
  nextRunAt: string | null
  lastRunAt: string | null
  lastError: string
  imported: TestflightImport['imported']
}

export function readTestflightState(value: unknown): TestflightState {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, any>
  const imported = raw.imported || {}
  return {
    appIds: readTestflightAppIds(raw.appIds) || [],
    cursor: raw.cursor && typeof raw.cursor === 'object' ? raw.cursor : {},
    nextRunAt: typeof raw.nextRunAt === 'string' ? raw.nextRunAt : null,
    lastRunAt: typeof raw.lastRunAt === 'string' ? raw.lastRunAt : null,
    lastError: typeof raw.lastError === 'string' ? raw.lastError : '',
    imported: { feedback: Number(imported.feedback) || 0, crashes: Number(imported.crashes) || 0, testers: Number(imported.testers) || 0 }
  }
}

export function serializeTestflightImport(row: ParseObject | null): TestflightImport {
  const state = readTestflightState(row?.get('testflightImport'))
  // A run that died with its process stops counting as running once the lock it held would have run out.
  const running = Boolean(row?.get('testflightRunning')) && Boolean(row?.updatedAt) && Date.now() - row!.updatedAt!.getTime() < 15 * 60_000
  return { appIds: state.appIds, running, lastRunAt: state.lastRunAt, lastError: state.lastError, imported: state.imported }
}

/** Picks the apps (none turns it off); a newly picked app imports on the worker's next tick. */
export async function setTestflightApps(row: ParseObject, appIds: string[]): Promise<void> {
  const state = readTestflightState(row.get('testflightImport'))
  state.appIds = appIds
  state.nextRunAt = appIds.length ? new Date().toISOString() : null
  row.set('testflightImport', state)
  await row.save(null, MASTER)
}

// ---- what a submission says (pure) -----------------------------------------------------------------

const gigabytes = (bytes: unknown) => (Number(bytes) > 0 ? `${(Number(bytes) / 1e9).toFixed(1)} GB` : '')

/** A tester's name, unless Apple only knows them as "Anonymous" (a public link). */
export function testerName(tester: Resource | undefined): string {
  const a = tester?.attributes || {}
  const name = [a.firstName, a.lastName].filter(part => typeof part === 'string' && part.trim()).join(' ').trim()
  return name === 'Anonymous' ? '' : name
}

/** The conversation a feedback or crash report becomes: its subject, and a first message with the comment and the device. */
export function testflightMessage(kind: Kind, attributes: Record<string, any>, app: { name: string, build: string }, crashLogUrl = ''): { subject: string, body: string } {
  const a = attributes || {}
  const comment = String(a.comment || '').trim()
  const firstLine = comment.split('\n')[0]!.trim()
  const where = [app.name, app.build && `build ${app.build}`].filter(Boolean).join(' ')
  const subject = kind === 'crash'
    ? `TestFlight crash${where ? ` in ${where}` : ''}`
    : `TestFlight feedback${firstLine ? `: ${firstLine}` : where ? ` on ${where}` : ''}`
  const join = (parts: unknown[], by = ' · ') => parts.filter(part => part !== null && part !== undefined && part !== '' && part !== false).join(by)
  const lines = [
    `TestFlight ${kind === 'crash' ? 'crash report' : 'feedback'}${where ? ` · ${where}` : ''}${a.createdDate ? ` · ${String(a.createdDate).slice(0, 16).replace('T', ' ')} UTC` : ''}`,
    join([a.deviceModel && `Device: ${a.deviceModel}`, join([a.devicePlatform, a.osVersion], ' '), a.architecture]),
    join([Number.isFinite(a.batteryPercentage) && `Battery ${a.batteryPercentage}%`, a.connectionType, a.locale, a.timeZone]),
    join([gigabytes(a.diskBytesAvailable) && `Disk free ${gigabytes(a.diskBytesAvailable)}${gigabytes(a.diskBytesTotal) ? ` of ${gigabytes(a.diskBytesTotal)}` : ''}`, Number(a.appUptimeInMilliseconds) > 0 && `Running for ${Math.round(Number(a.appUptimeInMilliseconds) / 1000)} s`]),
    crashLogUrl && `Crash log: ${crashLogUrl}`
  ].filter(Boolean)
  const details = lines.join('\n')
  const room = MESSAGE_BODY_MAX_LENGTH - details.length - 2
  return {
    subject: clampText(subject, Math.min(120, MESSAGE_SUBJECT_MAX_LENGTH)),
    body: `${comment ? `${comment.slice(0, room)}\n\n` : ''}${details}`
  }
}

/** Testers with an address, as contacts: tagged testflight, their name when Apple has one. */
export function testerContacts(testers: Resource[]): ContactInput[] {
  const out: ContactInput[] = []
  for (const tester of testers) {
    const { input, errors } = readContactInput({ email: tester.attributes?.email || '', name: testerName(tester), tags: ['testflight'] })
    if (!errors.length && input.email) out.push(input)
  }
  return out
}

// ---- running -----------------------------------------------------------------------------------------

/** Pages of a list, newest first, until `stop` says an item is already in (or MAX_PAGES). */
async function newest(token: string, path: string, stop: (item: Resource) => boolean): Promise<{ items: Resource[], included: Resource[] }> {
  const items: Resource[] = []
  const included: Resource[] = []
  let next: string | undefined = path
  for (let page = 0; next && page < MAX_PAGES; page++) {
    const got: Page | null = await ascGet<Page>(token, next)
    included.push(...(got?.included || []))
    for (const item of got?.data || []) {
      if (stop(item)) return { items, included }
      items.push(item)
    }
    next = got?.links?.next
  }
  return { items, included }
}

/** Apple's signed screenshot links expire: the pictures are copied into the project's storage. */
async function copyScreenshots(attributes: Record<string, any>, projectId: string, ownerId: string): Promise<Attachment[]> {
  const out: Attachment[] = []
  for (const shot of (Array.isArray(attributes.screenshots) ? attributes.screenshots : []).slice(0, MAX_ATTACHMENTS_PER_MESSAGE)) {
    const url = String(shot?.url || '')
    if (!url.startsWith('https://')) continue
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) continue
      const data = Buffer.from(await res.arrayBuffer())
      if (data.length > SCREENSHOT_MAX_BYTES) continue
      out.push(await storeAttachment(data, projectId, ownerId))
    } catch (error) {
      console.warn('[testflight] a screenshot was not copied:', (error as Error).message)
    }
  }
  return out
}

/** One submission into a conversation, unless it already is one. Returns whether it was new. */
async function importSubmission(project: ParseObject, token: string, kind: Kind, item: Resource, included: Map<string, Resource>, appName: string, notify: boolean): Promise<boolean> {
  const Parse = useParse()
  const key = `testflight:${item.id}`
  if (await new Parse.Query('Conversation').equalTo('project', project).equalTo('idempotencyKey', key).first(MASTER)) return false
  const a = item.attributes || {}
  const tester = included.get(`betaTesters:${item.relationships?.tester?.data?.id || ''}`)
  const build = included.get(`builds:${item.relationships?.build?.data?.id || ''}`)
  const email = normalizeEmail(a.email || tester?.attributes?.email)
  const name = testerName(tester)

  // An address already on file is that contact (as an email to the inbox is); otherwise a new one, from TestFlight.
  const existing = email ? await new Parse.Query('EndUser').equalTo('project', project).equalTo('email', email).descending('updatedAt').first(MASTER) : undefined
  if (!existing && email) await upsertContacts(project, [{ email, name, tags: ['testflight'] }], { via: 'testflight', fillOnly: true, origin: { type: 'testflight' } })
  const endUser = (email && await new Parse.Query('EndUser').equalTo('project', project).equalTo('email', email).descending('updatedAt').first(MASTER))
    || await ensureEndUser(project, { sub: `testflight:${tester?.id || item.id}`, name: name || 'TestFlight tester' }, { touch: false })

  const projectId = project.id || ''
  let crashLogUrl = ''
  if (kind === 'crash') {
    // Apple keeps a log for some crashes only: the others answer 404.
    const log = await ascGet<{ data?: Resource }>(token, `/betaFeedbackCrashSubmissions/${item.id}/crashLog`)
    const text = String(log?.data?.attributes?.logText || '')
    if (text) crashLogUrl = (await storeItemFile({ filename: `crash-${String(a.createdDate || '').slice(0, 10) || 'log'}.txt`, data: Buffer.from(text) }, projectId, endUser.id || 'testflight')).url
  }
  const attachments = kind === 'feedback' ? await copyScreenshots(a, projectId, endUser.id || 'testflight') : []
  const { subject, body } = testflightMessage(kind, a, { name: appName, build: String(build?.attributes?.version || '') }, crashLogUrl)
  const input = readMessageInput({ body, attachments, clientId: key }, projectId)
  const conversation = await createConversation(project, endUser, subject, null, { idempotencyKey: key }, 'agent')
  await appendEvent(conversation, { type: 'created', byName: 'TestFlight' })
  const { message } = await appendMessage({ conversation, sender: 'user', senderName: endUserDisplayName(endUser, { name }), input })
  if (notify) await notifyAgentsOfUserMessage({ project, conversation, endUser, message })
  return true
}

/** Every tester of the app with an address, as contacts. Returns how many are new. */
async function importTesters(project: ParseObject, token: string, appId: string): Promise<number> {
  const { items } = await newest(token, `/betaTesters?filter[apps]=${appId}&limit=200&fields[betaTesters]=firstName,lastName,email`, () => false)
  const inputs = testerContacts(items)
  let created = 0
  for (let i = 0; i < inputs.length; i += 1000) {
    const results = await upsertContacts(project, inputs.slice(i, i + 1000), { via: 'testflight', fillOnly: true, origin: { type: 'testflight' } })
    created += results.filter(r => r.status === 'created').length
  }
  return created
}

/** One run for up to RUN_BUDGET_MS; the worker continues it on its next tick when there is more. */
export async function runTestflightImport(id: string, options: { budgetMs?: number } = {}): Promise<{ ran: boolean }> {
  return await runExclusive(`sb:testflight:${id}`, 900, async () => {
    const row = await new (useParse()).Query('RevenueSource').include('project').get(id, MASTER)
    const project = row.get('project') as ParseObject
    const state = readTestflightState(row.get('testflightImport'))
    if (!state.appIds.length) return
    const save = async (more: boolean, error = '') => {
      state.lastRunAt = new Date().toISOString()
      state.lastError = error.slice(0, 500)
      state.nextRunAt = new Date(Date.now() + (more ? 0 : (error ? 60 : EVERY_MINUTES) * 60_000)).toISOString()
      row.set('testflightImport', state)
      row.set('testflightRunning', false)
      await row.save(null, MASTER)
    }
    if (!(await workspaceIsActive(await projectWorkspaceId(project)))) return await save(false, 'The workspace is not active')
    row.set('testflightRunning', true)
    await row.save(null, MASTER)
    const deadline = Date.now() + (options.budgetMs ?? RUN_BUDGET_MS)
    try {
      const token = await appleToken(parseCredentials(credentialsOf(row)))
      const apps = new Map(((await ascGet<Page>(token, `/apps?limit=200&fields[apps]=name`))?.data || []).map(app => [app.id, String(app.attributes?.name || app.id)]))
      let more = false
      for (const appId of state.appIds) {
        if (!apps.has(appId)) continue
        state.imported.testers += await importTesters(project, token, appId)
        for (const kind of ['feedback', 'crash'] as const) {
          const since = state.cursor[appId]?.[kind] || ''
          const list = kind === 'feedback' ? 'betaFeedbackScreenshotSubmissions' : 'betaFeedbackCrashSubmissions'
          const { items, included } = await newest(token, `/apps/${appId}/${list}?sort=-createdDate&limit=${PAGE}&include=build,tester&fields[builds]=version`, item => Boolean(since) && String(item.attributes?.createdDate || '') <= since)
          const byKey = new Map(included.map(r => [`${r.type}:${r.id}`, r]))
          // Oldest first, so the cursor only ever moves past what is in.
          for (const item of items.reverse()) {
            if (Date.now() > deadline) { more = true; break }
            if (await importSubmission(project, token, kind, item, byKey, apps.get(appId)!, Boolean(since))) state.imported[kind === 'crash' ? 'crashes' : 'feedback'] += 1
            state.cursor[appId] = { ...state.cursor[appId], [kind]: String(item.attributes?.createdDate || '') }
          }
          if (more) break
        }
        if (more) break
      }
      await save(more)
    } catch (error) {
      const why = String((error as { statusMessage?: string }).statusMessage || (error as Error).message || 'Import failed')
      console.warn(`[testflight] ${id} failed:`, why)
      await save(false, why)
    }
  }).then(result => ({ ran: result.ran }))
}

/** Imports whose turn it is. */
export async function dueTestflightImports(limit = 2): Promise<string[]> {
  // ponytail: reads every App Store source (one per project that connected it) and checks the time here; a
  // `testflightNextAt` column with an index once there are thousands.
  const rows = await new (useParse()).Query('RevenueSource').equalTo('source', 'apple').exists('testflightImport').notEqualTo('enabled', false).limit(1000).select('testflightImport').find(MASTER)
  const now = new Date().toISOString()
  return rows
    .filter((row) => { const s = readTestflightState(row.get('testflightImport')); return s.appIds.length > 0 && Boolean(s.nextRunAt) && s.nextRunAt! <= now })
    .slice(0, limit)
    .map(row => row.id || '')
}
