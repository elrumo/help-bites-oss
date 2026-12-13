defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'deletePush', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Delete a push',
    description: 'A scheduled push is cancelled and never goes; a sent one leaves the list (what the app reported about it stays in the stats). A push that is being sent cannot be stopped.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'project', in: 'query', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: '`{ deleted: true }`' }, 404: { description: 'No such push in the project.' }, 409: { description: 'It is being sent.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'marketing' })
  const project = await requireProject(ctx, String(getQuery(event).project || ''))
  await deletePush(project, String(getRouterParam(event, 'id') || ''))
  return { deleted: true }
})
