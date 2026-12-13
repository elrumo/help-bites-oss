defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'savePushSettings', security: [{ AgentSession: [] }],
    summary: 'Set the APNs key',
    description: 'The token key HelpBites sends your app\'s pushes with, from Apple Developer ▸ Keys (Apple Push Notifications service): `key` is the .p8 file\'s text, `keyId` the key\'s 10-character id, `teamId` your team id and `bundleId` the app\'s bundle identifier. One key sends to development (sandbox) and release builds alike. The key is stored sealed when the server has HELPBITES_SECRET and never returned; send the ids alone to change them and keep the key. From the panel only: an API key cannot.',
    requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['project', 'keyId', 'teamId', 'bundleId'], properties: { project: { type: 'string' }, key: { type: 'string' }, keyId: { type: 'string' }, teamId: { type: 'string' }, bundleId: { type: 'string' } } } } } },
    responses: { 200: { description: '`{ settings }`' }, 400: { description: 'The key does not read as a .p8 file, or an id is not what Apple gives.' }, 403: { description: 'Sent with an API key.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'projects.manage' })
  assertSession(ctx)
  const body = await readObjectBody(event)
  const project = await requireProject(ctx, String(body.project || ''))
  return { settings: await savePushSettings(project, body) }
})
