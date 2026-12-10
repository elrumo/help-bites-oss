defineRouteMeta({
  openAPI: {
    tags: ['Revenue'], operationId: 'runTestflightImport', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Import from TestFlight now',
    description: 'Starts an import in the background (poll GET /v1/admin/revenue/testflight/import for `running`) instead of waiting for the next half-hourly run. A run that has more to bring in than fits in it continues on its own.',
    parameters: [{ name: 'project', in: 'query', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: '`{ import: TestflightImport }` (running)' }, 400: { description: 'No app is chosen to import from.' }, 404: { description: 'Project not found, or the App Store is not connected.' }, 409: { description: 'An import is already running.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'marketing' })
  const project = await requireProject(ctx, String(getQuery(event).project || ''))
  const row = await requireRevenueSource(project, 'apple')
  const state = serializeTestflightImport(row)
  if (!state.appIds.length) throw createError({ statusCode: 400, statusMessage: 'Choose an app to import from first' })
  if (state.running) throw createError({ statusCode: 409, statusMessage: 'An import is already running' })
  row.set('testflightRunning', true)
  await row.save(null, MASTER)
  void runTestflightImport(row.id || '').catch(error => console.error('[testflight] run failed:', (error as Error).message))
  return { import: { ...state, running: true } }
})
