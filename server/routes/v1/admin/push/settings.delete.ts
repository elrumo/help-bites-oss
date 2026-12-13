defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'forgetPushSettings', security: [{ AgentSession: [] }],
    summary: 'Forget the APNs key',
    description: 'Deletes the stored key and ids. Installs stay registered; no push can go out until a key is set again. From the panel only.',
    parameters: [{ name: 'project', in: 'query', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: '`{ settings }`' }, 403: { description: 'Sent with an API key.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'projects.manage' })
  assertSession(ctx)
  const project = await requireProject(ctx, String(getQuery(event).project || ''))
  await forgetPushSettings(project)
  return { settings: serializePushSettings(project) }
})
