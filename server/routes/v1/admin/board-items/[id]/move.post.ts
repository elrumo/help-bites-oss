import { clientSource } from '../../../../../utils/clientSource'

defineRouteMeta({
  openAPI: {
    tags: ['Board'], operationId: 'moveBoardItem', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Move an item to another project',
    description: 'Moves this item to `projectId`, another project of the same workspace whose planning board is on. It keeps its id, title, descriptions, attachments, comments and history (a history entry records the move) and gets that project’s next `number`. It lands at the end of the same status if that board has it, else of its default status, and keeps only the labels that board also has; priority, assignee, estimate, target date and `public` stay. Its epic and release are cleared, and its links to the old project’s feedback posts, conversations and items, and the errors it was filed from, are removed (moving it back does not restore them). An epic that still has cards is refused: move or take out its cards first. The old project gets `board.item.updated` (a `project` change), the new one `board.item.created` with `movedFrom`.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'The item: its id, or `#N` with `project`' }, { name: 'project', in: 'query', schema: { type: 'string' }, description: 'The project the item is in' }],
    requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['projectId'], properties: { projectId: { type: 'string', description: 'The project to move it to' } } } } } },
    responses: { 200: { description: 'The item, as it is now in the new project.', content: { 'application/json': { schema: { type: 'object', properties: { item: { '$ref': '#/components/schemas/BoardItem' } } } } } }, 400: { description: 'No `projectId`, the item is already in that project, or that project has planning off.' }, 401: { description: 'Admin session or API key required.' }, 404: { description: 'Item, or the project to move it to, not found in this workspace.' }, 409: { description: 'An epic that still has cards.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'content' })
  const { project, row } = await scoped.boardItem(ctx, getRouterParam(event, 'id') || '', String(getQuery(event).project || '') || undefined)
  const body = await readBody(event).catch(() => ({}))
  const targetId = String(body?.projectId ?? '').trim()
  if (!targetId) throw createError({ statusCode: 400, statusMessage: 'Pass projectId, the project to move the item to' })
  // A project of another workspace is a 404, the same as one that does not exist.
  const target = await requireProject(ctx, targetId)
  const item = await moveBoardItem(project, target, ctx.agent, row, clientSource(event))
  return { item: await serializeBoardItem(target, item) }
})
