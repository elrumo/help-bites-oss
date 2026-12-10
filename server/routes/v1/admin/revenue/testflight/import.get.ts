defineRouteMeta({
  openAPI: {
    tags: ['Revenue'], operationId: 'getTestflightImport', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'TestFlight import settings',
    description: 'Which apps of the connected App Store account import their TestFlight feedback, crash reports and testers into this project (`appIds`, empty when it is off), whether a run is going, when it last ran, its last error and how many feedback reports, crash reports and new tester contacts it has brought in. See docs/REVENUE.md, *TestFlight import*.',
    parameters: [{ name: 'project', in: 'query', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: '`{ import: TestflightImport }`' }, 404: { description: 'Project not found, or the App Store is not connected.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'marketing' })
  const project = await requireProject(ctx, String(getQuery(event).project || ''))
  return { import: serializeTestflightImport(await requireRevenueSource(project, 'apple')) }
})
