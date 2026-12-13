import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PUSH_ACTIONS, PUSH_ID_KEY, PUSH_LIMITS } from '../shared/push'

// The native Push screen hand-ports the limits its compose form keeps; this keeps
// the copies in step with shared/push.ts.

const file = join(import.meta.dir, '../helpbites-native/App/Features/Push/PushScreen.swift')
const swift = existsSync(file) ? readFileSync(file, 'utf8') : ''
const limits = swift.slice(swift.indexOf('enum PushLimits'), swift.indexOf('struct PushScreen'))
const models = readFileSync(join(import.meta.dir, '../helpbites-native/App/Features/Push/PushModels.swift'), 'utf8')
// Not exported, so read from the source.
const payloadKey = readFileSync(join(import.meta.dir, '../shared/push.ts'), 'utf8').match(/PAYLOAD_KEY_RE = \/(.+)\/\n/)?.[1]

/** `static let name = 2048` in PushLimits, as a number. */
function constant(name: string): number | null {
  const match = limits.match(new RegExp(`static let ${name} = ([\\d_]+)\\b`))
  return match ? Number(match[1]!.replaceAll('_', '')) : null
}

describe('native push parity', () => {
  test('PushScreen.swift exists', () => {
    expect(existsSync(file)).toBe(true)
  })

  test('the limits the compose form keeps have the same values', () => {
    const used = ['title', 'body', 'payloadBytes', 'versions', 'scheduleDays'] as const
    expect(used.map(name => [name, constant(name)])).toEqual(used.map(name => [name, PUSH_LIMITS[name]]))
  })

  test('payload keys follow the same rule', () => {
    expect(payloadKey).toBeTruthy()
    expect(limits).toContain(`static let payloadKey = "${payloadKey}"`)
    expect(limits).toContain(`"${PUSH_ID_KEY}"`)
  })

  test('the actions are the same, in the same order', () => {
    const actions = [...models.slice(models.indexOf('static let actions')).matchAll(/\("([a-z]+)", String\(localized:/g)].map(m => m[1]!)
    expect(actions).toEqual([...PUSH_ACTIONS])
  })
})
