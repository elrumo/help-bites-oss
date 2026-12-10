import { TESTFLIGHT_IMPORT_APPS_MAX, readTestflightAppIds } from '#shared/revenue'

defineRouteMeta({
  openAPI: {
    tags: ['Revenue'], operationId: 'setTestflightImport', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Choose the apps that import from TestFlight',
    description: `Replaces the list of App Store Connect app ids (from GET /v1/admin/revenue/testflight) whose TestFlight data comes into this project, at most ${TESTFLIGHT_IMPORT_APPS_MAX}; an empty list turns the import off. Every 30 minutes each screenshot feedback and crash report becomes a support conversation from the person who sent it (device details, screenshots copied into storage, the crash log as a linked .txt when Apple keeps one), and every tester with an email becomes a contact with origin \`testflight\` and the tag \`testflight\`, never subscribed to marketing email. An app's first import brings in its history (the newest 500 of each kind) without emailing the team; later ones notify like any new message. A new app starts within a minute. Needs the projects.manage permission.`,
    parameters: [{ name: 'project', in: 'query', required: true, schema: { type: 'string' } }],
    requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['appIds'], properties: { appIds: { type: 'array', maxItems: TESTFLIGHT_IMPORT_APPS_MAX, items: { type: 'string', example: '6826364508' } } } } } } },
    responses: { 200: { description: '`{ import: TestflightImport }`' }, 400: { description: 'appIds is not a list of up to 10 app ids.' }, 404: { description: 'Project not found, or the App Store is not connected.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'projects.manage' })
  const project = await requireProject(ctx, String(getQuery(event).project || ''))
  const appIds = readTestflightAppIds((await readObjectBody(event)).appIds)
  if (!appIds) throw createError({ statusCode: 400, statusMessage: `appIds must be a list of up to ${TESTFLIGHT_IMPORT_APPS_MAX} App Store Connect app ids` })
  const row = await requireRevenueSource(project, 'apple')
  await setTestflightApps(row, appIds)
  return { import: serializeTestflightImport(row) }
})
