import { beforeEach, expect, test } from 'bun:test'
import { DEFAULT_BOARD_CONFIG } from '../shared/board'
import { moveBoardItem } from '../server/utils/board'
import { onDomainEvent } from '../server/utils/domainEvents'

// Moving a planning item to another project. board.ts leans on nitro's auto-imports and Parse, so a small in-memory
// Parse stands in: rows with get/set/unset/remove/save, and queries by equality (an array field matches a member).

const g = globalThis as Record<string, any>
let db: Row[] = []
let appended: Record<string, unknown>[] = []
let events: { type: string, projectId: string, data: Record<string, any> }[] = []

class Row {
  id = ''
  constructor(public className: string, public fields: Record<string, any> = {}) {}
  get(key: string) { return this.fields[key] }
  set(key: string, value: unknown) { this.fields[key] = value }
  unset(key: string) { delete this.fields[key] }
  remove(key: string, value: unknown) { this.fields[key] = (this.fields[key] || []).filter((v: unknown) => v !== value) }
  async save() {
    if (!this.id) { this.id = `${this.className[0]}${db.length + 1}`; db.push(this) }
    return this
  }
}

const same = (a: any, b: any) => Array.isArray(a) ? a.includes(b) : (a?.id ?? a) === (b?.id ?? b)
class Query {
  private tests: ((row: Row) => boolean)[] = []
  private max = Infinity
  constructor(private className: string) {}
  equalTo(field: string, value: unknown) { this.tests.push(row => same(field === 'objectId' ? row.id : row.get(field), value)); return this }
  greaterThan(field: string, value: string) { this.tests.push(row => row.id > value); return this }
  select() { return this }
  ascending() { return this }
  limit(n: number) { this.max = n; return this }
  async find() { return db.filter(row => row.className === this.className && this.tests.every(t => t(row))).sort((a, b) => a.id.localeCompare(b.id)).slice(0, this.max) }
  async first() { return (await this.find())[0] }
}

g.useParse = () => ({ Query, Object: { extend: (name: string) => class extends Row { constructor() { super(name) } }, saveAll: (rows: Row[]) => Promise.all(rows.map(row => row.save())) } })
g.MASTER = { useMasterKey: true }
g.pointerId = (value: any) => value?.id || ''
g.allocateProjectNumber = async () => 9
g.statusTransition = (_: unknown, from: string, to: string, completedAt: unknown) => ({ completedAt, changed: from !== to })
g.getConversation = async (id: string) => db.find(row => row.id === id)
g.appendEvent = async (_: unknown, event: Record<string, unknown>) => { appended.push(event) }
onDomainEvent('board-move-test', 'board.*', (event) => { events.push(event as any) })

const statuses = DEFAULT_BOARD_CONFIG.statuses.filter(s => s.key !== 'in-progress')
const projectRow = (id: string, name: string, board: object) => ({ id, get: (key: string) => (key === 'name' ? name : key === 'board' ? board : undefined) }) as any
const agent = { id: 'u1', get: () => 'Ada' } as any
const put = async (className: string, fields: Record<string, any>) => new Row(className, fields).save()

let from: any, to: any
beforeEach(() => {
  db = []
  appended = []
  events = []
  from = projectRow('p1', 'Old', { enabled: true })
  to = projectRow('p2', 'New', { enabled: true, statuses, labels: [{ key: 'api', label: 'API', color: 'neutral' }] })
})

test('a card moves with its comments and history, and leaves what belongs to the old project', async () => {
  const conversation = await put('Conversation', { project: from })
  const card = await put('BoardItem', {
    project: from, number: 3, kind: 'task', title: 'CSV export', status: 'in-progress', labels: ['editor', 'api'], priority: 'high', rank: 1,
    epicId: 'e1', releaseId: 'r1', feedbackPostIds: ['f1'], conversationIds: [conversation.id], errorKeys: ['glitchtip:1']
  })
  card.set('relatedItemIds', [(await put('BoardItem', { project: from })).id])
  const related = db.at(-1)!
  related.set('relatedItemIds', [card.id])
  const comment = await put('BoardItemComment', { project: from, item: card })
  const earlier = await put('BoardItemHistory', { project: from, itemId: card.id })

  const moved = await moveBoardItem(from, to, agent, card as any, 'web') as any
  expect(moved.fields).toMatchObject({ project: to, number: 9, status: 'backlog', labels: ['api'], priority: 'high', feedbackPostIds: [], conversationIds: [], relatedItemIds: [] })
  for (const field of ['epicId', 'releaseId', 'errorKeys']) expect(moved.get(field)).toBeUndefined()
  expect(moved.get('rank')).toBeGreaterThan(1)
  expect(related.get('relatedItemIds')).toEqual([])
  expect([comment.get('project'), earlier.get('project')]).toEqual([to, to])
  const entry = db.find(row => row.className === 'BoardItemHistory' && row !== earlier)!
  expect(entry.get('project')).toBe(to)
  expect(entry.get('changes').slice(0, 2)).toEqual([{ field: 'project', from: 'Old', to: 'New' }, { field: 'number', from: 3, to: 9 }])
  expect(appended).toEqual([expect.objectContaining({ type: 'board.unlinked', itemId: card.id, number: 3 })])
  await Bun.sleep(0)
  expect(events.map(e => [e.type, e.projectId])).toEqual([['board.item.updated', 'p1'], ['board.item.created', 'p2']])
  expect(events[1]!.data.movedFrom).toEqual({ projectId: 'p1', number: 3 })
})

test('the same project, a board that is off and an epic that still has cards are refused', async () => {
  const epic = await put('BoardItem', { project: from, kind: 'epic', status: 'planned' })
  await put('BoardItem', { project: from, epicId: epic.id })
  await expect(moveBoardItem(from, from, agent, epic as any)).rejects.toMatchObject({ statusCode: 400 })
  await expect(moveBoardItem(from, projectRow('p3', 'Off', { enabled: false }), agent, epic as any)).rejects.toMatchObject({ statusCode: 400 })
  await expect(moveBoardItem(from, to, agent, epic as any)).rejects.toMatchObject({ statusCode: 409 })
  expect(epic.get('project')).toBe(from)
})
