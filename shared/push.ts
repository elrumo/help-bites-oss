// App push notifications (docs/PUSH.md): what an app sends when it registers an install or reports a notification,
// what an operator sends to the installs, and the limits both sides keep. The server reads everything a phone sends
// through these readers; the native app's copy of the limits is Features/Push/PushScreen.swift.

export const PUSH_PLATFORMS = ['ios', 'macos'] as const
export type PushPlatform = typeof PUSH_PLATFORMS[number]

/** What happened to a notification on the device: shown, tapped, the thing it offered was used, or dismissed unused. */
export const PUSH_ACTIONS = ['sent', 'opened', 'tried', 'closed'] as const
export type PushAction = typeof PUSH_ACTIONS[number]

/** The kind of a HelpBites push's own events; any other kind is one of the app's local notifications. */
export const PUSH_KIND = 'push'
/** The payload key that carries a HelpBites push's id, so the app can report it opened. */
export const PUSH_ID_KEY = 'hbPush'
/** The payload key of a reply's push: the conversation it belongs to, so a tap can open it. */
export const PUSH_CONVERSATION_KEY = 'hbConversation'

export const PUSH_STATUSES = ['scheduled', 'sending', 'sent', 'failed'] as const
export type PushStatus = typeof PUSH_STATUSES[number]

export const PUSH_LIMITS = {
  title: 120,
  body: 500,
  /** The custom payload, as JSON (APNs takes 4 KB in all). */
  payloadBytes: 2048,
  /** Events in one report. */
  events: 50,
  /** App versions one push may target. */
  versions: 20,
  /** How old an event may be: an app keeps them while offline. */
  eventDays: 30,
  /** How far ahead a push may be scheduled. */
  scheduleDays: 60,
  /** Different local kind/detail pairs a project counts a day; more are dropped. */
  subjectsPerDay: 200
} as const

export type PushAudience = { platform: PushPlatform | null, versions: string[], sandbox: boolean }
export type PushCounts = { targeted: number, accepted: number, failed: number, unregistered: number }
export type PushEvent = { kind: string, detail: string, action: PushAction, day: string }
/** `broadcasts` false: an install that only takes the replies to the person on it, never the operator's pushes. */
export type PushInstallInput = { install: string, token: string, platform: PushPlatform, appVersion: string, build: string, sandbox: boolean, locale: string, broadcasts: boolean }

export const emptyPushCounts = (): PushCounts => ({ targeted: 0, accepted: 0, failed: 0, unregistered: 0 })

const INSTALL_RE = /^[A-Za-z0-9_-]{8,64}$/
const TOKEN_RE = /^[a-f0-9]{64,200}$/
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/
const LOCALE_RE = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8}){0,2}$/
const KIND_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/
const DETAIL_RE = /^[A-Za-z0-9._:-]{1,40}$/
/** Parse's object ids. */
const PUSH_ID_RE = /^[A-Za-z0-9]{10}$/
const PAYLOAD_KEY_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export const readInstallId = (value: unknown): string | null => (typeof value === 'string' && INSTALL_RE.test(value) ? value : null)
export const readPushId = (value: unknown): string | null => (typeof value === 'string' && PUSH_ID_RE.test(value) ? value : null)

/** An install as an app registers it, or the first thing wrong with it. Nothing personal: a random id, the token and the app's build. */
export function readPushInstall(body: Record<string, unknown>): { install?: PushInstallInput, error?: string } {
  const install = readInstallId(body.install)
  if (!install) return { error: 'install must be the random id the app made for itself (8 to 64 letters, digits, - and _)' }
  const token = typeof body.token === 'string' ? body.token.trim().toLowerCase() : ''
  if (!TOKEN_RE.test(token)) return { error: 'token must be the APNs device token, in hex' }
  const platform = PUSH_PLATFORMS.find(p => p === body.platform)
  if (!platform) return { error: 'platform must be ios or macos' }
  const appVersion = text(body.appVersion, 32)
  if (appVersion && !VERSION_RE.test(appVersion)) return { error: 'appVersion is a version such as 1.2.3' }
  const build = text(body.build, 32)
  if (build && !VERSION_RE.test(build)) return { error: 'build is a build number such as 42' }
  const locale = text(body.locale, 20)
  return { install: { install, token, platform, appVersion, build, sandbox: body.sandbox === true, locale: LOCALE_RE.test(locale) ? locale : '', broadcasts: body.broadcasts !== false } }
}

/** Who a push goes to. `sandbox` is a test send: only installs of development builds. */
export function readPushAudience(value: unknown): { audience: PushAudience, errors: string[] } {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const errors: string[] = []
  let platform: PushPlatform | null = null
  if (raw.platform !== undefined && raw.platform !== null && raw.platform !== '' && raw.platform !== 'all') {
    platform = PUSH_PLATFORMS.find(p => p === raw.platform) || null
    if (!platform) errors.push('audience.platform must be ios, macos or all')
  }
  const versions = Array.isArray(raw.versions) ? [...new Set(raw.versions.map(v => String(v).trim()).filter(Boolean))] : []
  if (versions.some(v => !VERSION_RE.test(v))) errors.push('audience.versions are app versions such as 1.2.3')
  if (versions.length > PUSH_LIMITS.versions) errors.push(`audience.versions takes at most ${PUSH_LIMITS.versions} versions`)
  return { audience: { platform, versions: versions.slice(0, PUSH_LIMITS.versions), sandbox: raw.sandbox === true }, errors }
}

export function pushAudienceMatches(audience: PushAudience, install: { platform: string, appVersion: string, sandbox: boolean }): boolean {
  if (audience.sandbox !== install.sandbox) return false
  if (audience.platform && audience.platform !== install.platform) return false
  return !audience.versions.length || audience.versions.includes(install.appVersion)
}

/**
 * The push that tells a person the team answered them: who wrote, the start of what they wrote, grouped by
 * conversation (`thread-id`), and the conversation's id under `hbConversation` for the app to open on a tap.
 */
export function replyPushPayload(input: { conversationId: string, sender: string, body: string }): Record<string, unknown> {
  const body = input.body.replace(/\s+/g, ' ').trim()
  return {
    aps: {
      alert: { title: input.sender.trim().slice(0, PUSH_LIMITS.title) || 'New reply', body: body.length > 180 ? `${body.slice(0, 179)}…` : body || 'Sent you a reply' },
      sound: 'default',
      'thread-id': input.conversationId
    },
    [PUSH_CONVERSATION_KEY]: input.conversationId
  }
}

/** Extra keys for the app beside the alert (`{ whatsNew: "0.9.3" }`): flat, small, never `aps` or the push id's own key. */
export function readPushPayload(value: unknown): { payload: Record<string, unknown>, errors: string[] } {
  if (value === undefined || value === null || value === '') return { payload: {}, errors: [] }
  if (typeof value !== 'object' || Array.isArray(value)) return { payload: {}, errors: ['payload must be a JSON object'] }
  const payload = value as Record<string, unknown>
  const errors: string[] = []
  for (const key of Object.keys(payload)) {
    if (!PAYLOAD_KEY_RE.test(key) || key === 'aps' || key === PUSH_ID_KEY || key === PUSH_CONVERSATION_KEY) errors.push(`payload cannot use the key "${key.slice(0, 40)}"`)
  }
  if (new TextEncoder().encode(JSON.stringify(payload)).length > PUSH_LIMITS.payloadBytes) errors.push(`payload is at most ${PUSH_LIMITS.payloadBytes} bytes of JSON`)
  return { payload: errors.length ? {} : payload, errors }
}

/** YYYY-MM-DD (UTC) of an event's time: ISO text or Unix seconds, within the last 30 days, else today. */
function eventDay(at: unknown, now: Date): string {
  const ms = typeof at === 'number' ? at * 1000 : typeof at === 'string' ? Date.parse(at) : Number.NaN
  const ok = Number.isFinite(ms) && ms <= now.getTime() + 86_400_000 && ms >= now.getTime() - PUSH_LIMITS.eventDays * 86_400_000
  return new Date(ok ? Math.min(ms, now.getTime()) : now.getTime()).toISOString().slice(0, 10)
}

/**
 * The events of one report that can be counted, and how many were not. A HelpBites push's open is `{ action: 'opened', push }`;
 * a local notification's is `{ action, kind, detail? }`. Anything else is dropped, never an error: an app keeps no events it
 * could fix by sending them again.
 */
export function readPushEvents(value: unknown, now = new Date()): { events: PushEvent[], dropped: number } {
  const list = Array.isArray(value) ? value.slice(0, PUSH_LIMITS.events) : []
  let dropped = Array.isArray(value) ? Math.max(0, value.length - PUSH_LIMITS.events) : 0
  const events: PushEvent[] = []
  for (const item of list) {
    const raw = item && typeof item === 'object' && !Array.isArray(item) ? item as Record<string, unknown> : {}
    const action = PUSH_ACTIONS.find(a => a === raw.action)
    const push = raw.push === undefined ? null : readPushId(raw.push)
    const kind = typeof raw.kind === 'string' && KIND_RE.test(raw.kind) && raw.kind !== PUSH_KIND ? raw.kind : null
    const detail = raw.detail === undefined || raw.detail === null || raw.detail === '' ? '' : typeof raw.detail === 'string' && DETAIL_RE.test(raw.detail) ? raw.detail : null
    if (!action || (push ? raw.kind !== undefined && raw.kind !== PUSH_KIND : !kind) || (raw.push !== undefined && !push) || detail === null) {
      dropped++
      continue
    }
    events.push(push ? { kind: PUSH_KIND, detail: push, action, day: eventDay(raw.at, now) } : { kind: kind!, detail, action, day: eventDay(raw.at, now) })
  }
  return { events, dropped }
}
