import { afterAll, describe, expect, test } from 'bun:test'
import { Glob } from 'bun'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Parse from 'parse/node'
import { PARSE_CONNECTION, useParse } from '../server/utils/parse'

// Parse Server drops the requests waiting on an idle connection it is closing, so the app never
// reuses one (server/utils/parse.ts).

const ports: number[] = []
const connections: (string | null)[] = []
const server = Bun.serve({
  port: 0,
  fetch(request, self) {
    ports.push(self.requestIP(request)!.port)
    connections.push(request.headers.get('connection'))
    return Response.json({ results: [], objectId: 'x1', createdAt: '2026-01-01T00:00:00.000Z' })
  }
})

const env = { PARSE_URL: process.env.PARSE_URL, PARSE_ID: process.env.PARSE_ID, PARSE_MASTER_KEY: process.env.PARSE_MASTER_KEY }
const sdk = Object.fromEntries(['SERVER_URL', 'APPLICATION_ID', 'MASTER_KEY', 'REQUEST_HEADERS'].map(key => [key, Parse.CoreManager.get(key)]))
afterAll(() => {
  server.stop(true)
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete process.env[key]; else process.env[key] = value
  for (const [key, value] of Object.entries(sdk)) Parse.CoreManager.set(key, value)
})

describe('requests to Parse', () => {
  test('the SDK opens a connection for each read and write', async () => {
    Object.assign(process.env, { PARSE_URL: `http://127.0.0.1:${server.port}/parse`, PARSE_ID: 'app', PARSE_MASTER_KEY: 'master' })
    const client = useParse()
    // Another test file may have set the shared client up first, with its own address.
    client.serverURL = process.env.PARSE_URL!
    for (let i = 0; i < 3; i++) await new client.Query('Thing').find({ useMasterKey: true })
    await new client.Object('Thing').save({ a: 1 }, { useMasterKey: true })
    expect(connections).toEqual(['close', 'close', 'close', 'close'])
    expect(new Set(ports).size).toBe(4)
  })

  test('so does every direct call', () => {
    const root = join(import.meta.dir, '../server')
    const calls: string[] = []
    for (const file of new Glob('**/*.ts').scanSync(root)) {
      const source = readFileSync(join(root, file), 'utf8')
      if (!source.includes('process.env.PARSE_URL')) continue
      for (const [call] of source.matchAll(/fetch\(`\$\{(?:process\.env\.PARSE_URL|base\.origin)\}[\s\S]*?headers: \{[\s\S]*?\}/g)) calls.push(`${file}: ${call}`)
    }
    expect(calls.length).toBeGreaterThanOrEqual(7)
    expect(calls.filter(call => !call.includes('...PARSE_CONNECTION'))).toEqual([])
    expect(PARSE_CONNECTION).toEqual({ Connection: 'close' })
  })
})
