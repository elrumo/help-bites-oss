import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TESTFLIGHT_IMPORT_APPS_MAX, readTestflightAppIds } from '../shared/revenue'
import { MESSAGE_BODY_MAX_LENGTH } from '../shared/support'
import { readTestflightState, testerContacts, testerName, testflightMessage } from '../server/utils/revenue/testflightImport'

// Shapes as App Store Connect returns them (betaFeedbackScreenshotSubmissions, betaFeedbackCrashSubmissions, betaTesters).
const feedback = {
  createdDate: '2026-12-09T17:49:26.398Z', comment: 'A left-handed mode for the editing panel would be nice.\nThanks!', email: 'tester@example.com',
  deviceModel: 'iPad13_8', devicePlatform: 'IOS', osVersion: '27.2.1', architecture: 'arm64e', batteryPercentage: 90,
  connectionType: 'WIFI', locale: 'fr-FR', timeZone: 'Europe/Paris', diskBytesAvailable: 18472960000, diskBytesTotal: 127573196800,
  appUptimeInMilliseconds: null, screenshots: []
}

describe('a submission as a conversation', () => {
  test('feedback: the comment first, then the build and the device; the subject is its first line', () => {
    const { subject, body } = testflightMessage('feedback', feedback, { name: 'LightBites', build: '2611271722' })
    expect(subject).toBe('TestFlight feedback: A left-handed mode for the editing panel would be nice.')
    expect(body.startsWith('A left-handed mode for the editing panel would be nice.\nThanks!\n\n')).toBe(true)
    expect(body).toContain('TestFlight feedback · LightBites build 2611271722 · 2026-12-09 17:49 UTC')
    expect(body).toContain('Device: iPad13_8 · IOS 27.2.1 · arm64e')
    expect(body).toContain('Battery 90% · WIFI · fr-FR · Europe/Paris')
    expect(body).toContain('Disk free 18.5 GB of 127.6 GB')
    expect(body).not.toContain('Running for')
    expect(body).not.toContain('null')
  })

  test('a crash names the app and links its log; no comment leaves only the details', () => {
    const { subject, body } = testflightMessage('crash', { ...feedback, comment: '', appUptimeInMilliseconds: 3000 }, { name: 'LightBites', build: '42' }, 'https://files.example.com/p/crash.txt')
    expect(subject).toBe('TestFlight crash in LightBites build 42')
    expect(body.startsWith('TestFlight crash report')).toBe(true)
    expect(body).toContain('Running for 3 s')
    expect(body).toContain('Crash log: https://files.example.com/p/crash.txt')
  })

  test('a long comment is cut so the message fits, and a long subject too', () => {
    const { subject, body } = testflightMessage('feedback', { ...feedback, comment: 'x'.repeat(20_000) }, { name: 'App', build: '1' })
    expect(body.length).toBeLessThanOrEqual(MESSAGE_BODY_MAX_LENGTH)
    expect(body).toContain('Device: iPad13_8')
    expect(subject.length).toBeLessThanOrEqual(120)
  })
})

describe('testers as contacts', () => {
  const tester = (id: string, attributes: Record<string, unknown>) => ({ id, type: 'betaTesters', attributes })

  test('a public link tester is nameless ("Anonymous"), an invited one keeps their name', () => {
    expect(testerName(tester('a', { firstName: 'Anonymous', lastName: null }))).toBe('')
    expect(testerName(tester('b', { firstName: 'Ada', lastName: 'Lovelace' }))).toBe('Ada Lovelace')
    expect(testerName(undefined)).toBe('')
  })

  test('only testers with a valid address become contacts, tagged testflight, never subscribed', () => {
    const contacts = testerContacts([
      tester('a', { firstName: 'Anonymous', email: null }),
      tester('b', { firstName: 'Ada', lastName: 'Lovelace', email: 'Ada@Example.com ' }),
      tester('c', { firstName: 'Bad', email: 'not-an-address' })
    ])
    expect(contacts).toEqual([{ email: 'ada@example.com', name: 'Ada Lovelace', tags: ['testflight'] }])
    expect(contacts[0]).not.toHaveProperty('subscription')
  })
})

describe('settings and state', () => {
  test('app ids are digits, unique and at most ten', () => {
    expect(readTestflightAppIds(['6826364508', '6826364508', ' 1551639983'])).toEqual(['6826364508', '1551639983'])
    expect(readTestflightAppIds([])).toEqual([])
    expect(readTestflightAppIds(['abc'])).toBeNull()
    expect(readTestflightAppIds('6826364508')).toBeNull()
    expect(readTestflightAppIds(Array.from({ length: TESTFLIGHT_IMPORT_APPS_MAX + 1 }, (_, i) => String(i + 1)))).toBeNull()
  })

  test('a missing or damaged state reads as off with nothing imported', () => {
    expect(readTestflightState(undefined)).toEqual({ appIds: [], cursor: {}, nextRunAt: null, lastRunAt: null, lastError: '', imported: { feedback: 0, crashes: 0, testers: 0 } })
    expect(readTestflightState({ appIds: ['x'], imported: { feedback: '3' } }).appIds).toEqual([])
    expect(readTestflightState({ appIds: ['1'], imported: { feedback: '3' } }).imported.feedback).toBe(3)
  })
})

test('the native app reads the same import state and offers the same contact origin', () => {
  const native = (path: string) => readFileSync(join(import.meta.dir, '../helpbites-native/App/Features', path), 'utf8')
  const models = native('Revenue/RevenueModels.swift')
  for (const field of ['appIds', 'running', 'lastRunAt', 'lastError', 'feedback, crashes, testers']) expect(models).toContain(field)
  const section = native('Revenue/TestflightSection.swift')
  expect(section).toContain('/v1/admin/revenue/testflight/import?project=')
  expect(section).toContain('/v1/admin/revenue/testflight/import/run?project=')
})
