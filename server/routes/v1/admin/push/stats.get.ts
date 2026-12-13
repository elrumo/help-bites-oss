defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'getPushStats', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Notification numbers the app reported',
    description: 'What the app reported over the last `days` (default 30, up to 365). `days` lists one row per day, kind, detail and action with its `count` and `installs` (different installs that day, an estimate within about 1%); HelpBites\' own pushes are kind `push` with the push\'s id as `detail`. `notifications` totals each of the app\'s local notifications by kind and detail: for each action (`sent`, `opened`, `tried`, `closed`) its count and installs (each install counted once a day).',
    parameters: [{ name: 'project', in: 'query', required: true, schema: { type: 'string' } }, { name: 'days', in: 'query', required: false, schema: { type: 'integer' } }],
    responses: { 200: { description: '`{ since, days, notifications }`' }, 404: { description: 'No such project.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'marketing' })
  const query = getQuery(event)
  const project = await requireProject(ctx, String(query.project || ''))
  const days = Math.min(365, Math.max(1, Number(query.days) || 30))
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10)
  setHeader(event, 'Cache-Control', 'no-store')
  return { since, ...await pushStats(project, since) }
})
