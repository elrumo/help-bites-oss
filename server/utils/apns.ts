import { createPrivateKey, sign } from 'node:crypto'
import http2 from 'node:http2'

// Apple's push service over HTTP/2 (APNs takes nothing else; Bun's fetch speaks HTTP/1.1 and APNs answers it with a
// malformed response). A token key (.p8) signs a JWT that APNs accepts for an hour; one key serves every app of its
// team, in both the sandbox and production. Two users: the team's own HelpBites app (APNS_* in the env, below) and each
// project's app (its key stored sealed on the project, server/utils/push.ts).

export type ApnsKey = { keyId: string, teamId: string, bundleId: string, key: string }
export type ApnsResult = { status: 'sent' | 'unregistered' | 'failed', reason?: string }

type Device = { token: string, env: string }
type Push = { title: string, body: string, badge: number, conversationId: string }

const HOSTS = { sandbox: 'https://api.sandbox.push.apple.com', production: 'https://api.push.apple.com' } as const
// APNs refuses a token renewed more often than every 20 minutes, and one older than an hour.
const JWT_SECONDS = 50 * 60
const jwts = new Map<string, { jwt: string, expiresAt: number }>()

function envKey(): ApnsKey | null {
  const { APNS_KEY_ID: keyId, APNS_TEAM_ID: teamId, APNS_BUNDLE_ID: bundleId, APNS_KEY: key } = process.env
  return keyId && teamId && bundleId && key ? { keyId, teamId, bundleId, key: key.replace(/\\n/g, '\n') } : null
}

export function isAPNsConfigured(): boolean {
  return Boolean(envKey())
}

/** A push to the team's own HelpBites app, with the key from the env. */
export async function sendAPNs(device: Device, push: Push): Promise<'sent' | 'unregistered' | 'failed'> {
  const key = envKey()
  if (!key) return 'failed'
  const sandbox = (process.env.APNS_ENV || device.env) !== 'production'
  const result = await sendApnsBatch(key, [{ token: device.token, sandbox }], { aps: { alert: { title: push.title, body: push.body }, sound: 'default', badge: push.badge }, conversationId: push.conversationId })
  if (result[0]?.status === 'failed') console.warn(`[apns] ${result[0].reason || 'failed'}`)
  return result[0]?.status || 'failed'
}

/** Checks a pasted .p8 key: an EC private key Node can read. The error says what to paste instead. */
export function checkApnsKey(pem: string): string | null {
  try {
    const key = createPrivateKey(pem)
    return key.asymmetricKeyType === 'ec' ? null : 'The key is not an APNs key: paste the .p8 file Apple gave you'
  } catch {
    return 'The key does not read as a .p8 file: paste all of it, BEGIN and END lines included'
  }
}

function apnsJWT(key: ApnsKey): string {
  const cacheKey = `${key.teamId}:${key.keyId}`
  const hit = jwts.get(cacheKey)
  if (hit && Date.now() < hit.expiresAt) return hit.jwt
  const input = `${base64url({ alg: 'ES256', kid: key.keyId })}.${base64url({ iss: key.teamId, iat: Math.floor(Date.now() / 1000) })}`
  const signature = sign('sha256', Buffer.from(input), { key: createPrivateKey(key.key), dsaEncoding: 'ieee-p1363' }).toString('base64url')
  const jwt = `${input}.${signature}`
  jwts.set(cacheKey, { jwt, expiresAt: Date.now() + JWT_SECONDS * 1000 })
  return jwt
}

function base64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

/**
 * Sends one payload to many devices, over one connection per environment, `parallel` at a time. Never throws: each device
 * gets its result. 410 (and 400 Unregistered) means the app is gone from the device: the caller forgets the token.
 */
export async function sendApnsBatch(key: ApnsKey, devices: Array<{ token: string, sandbox: boolean }>, payload: Record<string, unknown>, options: { parallel?: number, collapseId?: string } = {}): Promise<ApnsResult[]> {
  const results: ApnsResult[] = Array.from({ length: devices.length }, () => ({ status: 'failed' as const, reason: 'Not sent' }))
  let jwt: string
  try {
    jwt = apnsJWT(key)
  } catch {
    return results.map(() => ({ status: 'failed', reason: 'The APNs key does not sign' }))
  }
  const body = JSON.stringify(payload)
  for (const sandbox of [true, false]) {
    const indexes = devices.flatMap((device, i) => device.sandbox === sandbox ? [i] : [])
    if (!indexes.length) continue
    let session: http2.ClientHttp2Session
    try {
      session = http2.connect(sandbox ? HOSTS.sandbox : HOSTS.production)
    } catch (error) {
      for (const i of indexes) results[i] = { status: 'failed', reason: (error as Error).message }
      continue
    }
    session.on('error', () => {})
    const parallel = Math.max(1, Math.min(options.parallel || 50, 200))
    for (let start = 0; start < indexes.length; start += parallel) {
      await Promise.all(indexes.slice(start, start + parallel).map(async (i) => {
        results[i] = await post(session, devices[i]!.token, jwt, key.bundleId, body, options.collapseId)
      }))
    }
    session.close()
  }
  return results
}

function post(session: http2.ClientHttp2Session, token: string, jwt: string, topic: string, body: string, collapseId?: string): Promise<ApnsResult> {
  return new Promise((resolve) => {
    let status = 0
    let text = ''
    const done = (result: ApnsResult) => resolve(result)
    try {
      const headers: Record<string, string> = {
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        'authorization': `bearer ${jwt}`,
        'apns-topic': topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'content-type': 'application/json'
      }
      if (collapseId) headers['apns-collapse-id'] = collapseId.slice(0, 64)
      const stream = session.request(headers)
      stream.setTimeout(15_000, () => { stream.close(); done({ status: 'failed', reason: 'APNs did not answer' }) })
      stream.on('response', (h) => { status = Number(h[':status']) || 0 })
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => { if (text.length < 500) text += chunk })
      stream.on('error', error => done({ status: 'failed', reason: error.message }))
      stream.on('end', () => {
        if (status === 200) return done({ status: 'sent' })
        let reason = `${status}`
        try { reason = String(JSON.parse(text).reason || reason) } catch {}
        done({ status: status === 410 || reason === 'Unregistered' ? 'unregistered' : 'failed', reason })
      })
      stream.end(body)
    } catch (error) {
      done({ status: 'failed', reason: (error as Error).message })
    }
  })
}
