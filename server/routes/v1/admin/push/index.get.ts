defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'listPushes', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Pushes, installs and push settings',
    description: 'The project\'s app pushes, newest first (up to `limit`, default 100, at most 200), each with its numbers: `counts` (`targeted` installs, `accepted` by APNs, `failed`, `unregistered`: the app is gone from the device and the install was forgotten), `reasons` (APNs\' reason for each failure, counted), `opened` (taps the app reported: `count`, and `installs`, each counted once a day) and `openRate` (opened installs over accepted). `installs` counts the registered installs by platform, app version and sandbox (development builds), which is what an audience is drawn from. `settings` says whether the APNs key is set, with its key id, team id and bundle id; the key itself is never returned.',
    parameters: [{ name: 'project', in: 'query', required: true, schema: { type: 'string' } }, { name: 'limit', in: 'query', required: false, schema: { type: 'integer' } }],
    responses: { 200: { description: '`{ settings, pushes, installs: { total, groups } }`' }, 404: { description: 'No such project.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'marketing' })
  const query = getQuery(event)
  const project = await requireProject(ctx, String(query.project || ''))
  const [pushes, groups] = await Promise.all([listPushes(project, Number(query.limit) || 100), pushInstallGroups(project)])
  setHeader(event, 'Cache-Control', 'no-store')
  return { settings: serializePushSettings(project), pushes, installs: { total: groups.reduce((sum, g) => sum + g.count, 0), groups } }
})
