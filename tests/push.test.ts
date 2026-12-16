import { describe, expect, test } from 'bun:test'
import { PUSH_CONVERSATION_KEY, PUSH_LIMITS, pushAudienceMatches, readPushAudience, readPushEvents, readPushInstall, readPushPayload, replyPushPayload } from '../shared/push'

const TOKEN = 'ab'.repeat(32)
const NOW = new Date('2026-12-13T12:00:00Z')

describe('an install as an app registers it', () => {
  test('keeps the fields it needs and nothing else', () => {
    const { install } = readPushInstall({ install: 'abc-12345', token: TOKEN.toUpperCase(), platform: 'ios', sandbox: true, appVersion: '0.9.3', build: '2612131226', locale: 'en-GB', email: 'ada@example.com' })
    expect(install).toEqual({ install: 'abc-12345', token: TOKEN, platform: 'ios', appVersion: '0.9.3', build: '2612131226', sandbox: true, locale: 'en-GB', broadcasts: true })
  })

  test('refuses what is not an install, a token or a platform', () => {
    expect(readPushInstall({ install: 'short', token: TOKEN, platform: 'ios' }).error).toContain('install')
    expect(readPushInstall({ install: 'abc-12345', token: 'not-hex', platform: 'ios' }).error).toContain('token')
    expect(readPushInstall({ install: 'abc-12345', token: TOKEN, platform: 'android' }).error).toContain('platform')
    expect(readPushInstall({ install: 'abc-12345', token: TOKEN, platform: 'macos', appVersion: '<script>' }).error).toContain('appVersion')
  })

  test('a locale that is not one is left out, and sandbox is only ever true when sent as true', () => {
    const { install } = readPushInstall({ install: 'abc-12345', token: TOKEN, platform: 'macos', locale: '../../etc', sandbox: 'yes' })
    expect(install?.locale).toBe('')
    expect(install?.sandbox).toBe(false)
  })

  test('an install takes the operator\'s pushes unless it says it only wants replies', () => {
    expect(readPushInstall({ install: 'abc-12345', token: TOKEN, platform: 'ios', broadcasts: 'no' }).install?.broadcasts).toBe(true)
    expect(readPushInstall({ install: 'abc-12345', token: TOKEN, platform: 'ios', broadcasts: false }).install?.broadcasts).toBe(false)
  })
})

describe('the events an app reports', () => {
  test('a HelpBites push opened, and a local notification with its detail', () => {
    const { events, dropped } = readPushEvents([
      { action: 'opened', push: 'Xy12Ab34Cd' },
      { action: 'sent', kind: 'comeBack', detail: 'glow' },
      { action: 'tried', kind: 'comeBack', detail: 'glow', at: '2026-12-12T09:00:00Z' },
      { action: 'sent', kind: 'betaSurvey' }
    ], NOW)
    expect(dropped).toBe(0)
    expect(events).toEqual([
      { kind: 'push', detail: 'Xy12Ab34Cd', action: 'opened', day: '2026-12-13' },
      { kind: 'comeBack', detail: 'glow', action: 'sent', day: '2026-12-13' },
      { kind: 'comeBack', detail: 'glow', action: 'tried', day: '2026-12-12' },
      { kind: 'betaSurvey', detail: '', action: 'sent', day: '2026-12-13' }
    ])
  })

  test('drops what does not fit instead of failing the report', () => {
    const { events, dropped } = readPushEvents([
      { action: 'clicked', kind: 'comeBack' },
      { action: 'sent', kind: 'push' },
      { action: 'opened', push: 'not an id' },
      { action: 'opened', push: 'Xy12Ab34Cd', kind: 'comeBack' },
      { action: 'sent', kind: 'a'.repeat(33) },
      { action: 'sent', kind: 'comeBack', detail: 'has spaces' },
      { action: 'sent', kind: '$where' },
      'sent',
      null
    ], NOW)
    expect(events).toEqual([])
    expect(dropped).toBe(9)
  })

  test('caps a report, and keeps an event out of the far past and the future', () => {
    const many = Array.from({ length: PUSH_LIMITS.events + 5 }, () => ({ action: 'sent', kind: 'update', detail: '0.9.3' }))
    const { events, dropped } = readPushEvents(many, NOW)
    expect(events.length).toBe(PUSH_LIMITS.events)
    expect(dropped).toBe(5)
    expect(readPushEvents([{ action: 'sent', kind: 'update', at: '2020-01-01T00:00:00Z' }], NOW).events[0]!.day).toBe('2026-12-13')
    expect(readPushEvents([{ action: 'sent', kind: 'update', at: '2027-06-01T00:00:00Z' }], NOW).events[0]!.day).toBe('2026-12-13')
    expect(readPushEvents([{ action: 'sent', kind: 'update', at: Date.parse('2026-12-10T08:00:00Z') / 1000 }], NOW).events[0]!.day).toBe('2026-12-10')
    expect(readPushEvents('nope', NOW)).toEqual({ events: [], dropped: 0 })
  })
})

describe('what an operator sends', () => {
  test('a payload is flat, small, and never takes the alert or the push id', () => {
    expect(readPushPayload({ whatsNew: '0.9.3' })).toEqual({ payload: { whatsNew: '0.9.3' }, errors: [] })
    expect(readPushPayload({ aps: {} }).errors.length).toBe(1)
    expect(readPushPayload({ hbPush: 'x' }).errors.length).toBe(1)
    expect(readPushPayload(['a']).errors.length).toBe(1)
    expect(readPushPayload({ big: 'x'.repeat(PUSH_LIMITS.payloadBytes) }).errors[0]).toContain('bytes')
    expect(readPushPayload(undefined)).toEqual({ payload: {}, errors: [] })
  })

  test('an audience: platform, versions and a sandbox-only test send', () => {
    const { audience, errors } = readPushAudience({ platform: 'ios', versions: ['0.9.3', '0.9.3', '0.9.2'], sandbox: true })
    expect(errors).toEqual([])
    expect(audience).toEqual({ platform: 'ios', versions: ['0.9.3', '0.9.2'], sandbox: true })
    expect(readPushAudience({ platform: 'all' }).audience).toEqual({ platform: null, versions: [], sandbox: false })
    expect(readPushAudience({ platform: 'android' }).errors.length).toBe(1)
    expect(readPushAudience({ versions: Array.from({ length: 21 }, (_, i) => `1.${i}`) }).errors.length).toBe(1)
  })

  test('a test send reaches development builds only, a real one release builds only', () => {
    const dev = { platform: 'ios', appVersion: '0.9.3', sandbox: true }
    const release = { platform: 'ios', appVersion: '0.9.3', sandbox: false }
    const test = readPushAudience({ sandbox: true }).audience
    const real = readPushAudience({}).audience
    expect([pushAudienceMatches(test, dev), pushAudienceMatches(test, release)]).toEqual([true, false])
    expect([pushAudienceMatches(real, dev), pushAudienceMatches(real, release)]).toEqual([false, true])
    expect(pushAudienceMatches(readPushAudience({ platform: 'macos' }).audience, release)).toBe(false)
    expect(pushAudienceMatches(readPushAudience({ versions: ['0.9.2'] }).audience, release)).toBe(false)
  })
})

describe('the push that tells a person the team answered', () => {
  test('says who wrote and the start of it, grouped and opened by its conversation', () => {
    const payload = replyPushPayload({ conversationId: 'Ab12Cd34Ef', sender: 'Elias', body: 'Thanks!\n\nThat is in the next update.' })
    expect(payload).toEqual({
      aps: { alert: { title: 'Elias', body: 'Thanks! That is in the next update.' }, sound: 'default', 'thread-id': 'Ab12Cd34Ef' },
      [PUSH_CONVERSATION_KEY]: 'Ab12Cd34Ef'
    })
  })

  test('a long reply is cut, and an empty sender or body still says something', () => {
    const long = replyPushPayload({ conversationId: 'c', sender: '', body: 'x'.repeat(400) }).aps as { alert: { title: string, body: string } }
    expect(long.alert.body.length).toBe(180)
    expect(long.alert.body.endsWith('…')).toBe(true)
    expect(long.alert.title).toBe('New reply')
    expect((replyPushPayload({ conversationId: 'c', sender: 'Elias', body: '  ' }).aps as { alert: { body: string } }).alert.body).toBe('Sent you a reply')
  })

  test('an operator push cannot pose as a reply', () => {
    expect(readPushPayload({ [PUSH_CONVERSATION_KEY]: 'x' }).errors.length).toBe(1)
  })
})
