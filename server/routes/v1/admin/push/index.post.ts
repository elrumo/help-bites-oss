defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'sendPush', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Send or schedule a push',
    description: 'Sends a notification to the app\'s installs. `title` (up to 120 characters) and `body` (up to 500); at least one. `payload` is extra keys for your app beside the alert, flat JSON up to 2 KB (for example `{ "whatsNew": "1.4" }` to open a page); `aps` and `hbPush` are taken: HelpBites puts the push\'s id in `hbPush`, so the app can report it opened. `audience`: `platform` (`ios`, `macos`, or left out for both), `versions` (app versions, up to 20; left out for all) and `sandbox` (true: only development builds, a test send; false, the default: only release builds). `sendAt` (ISO time, up to 60 days ahead) schedules it; left out, it goes now. Needs the APNs key in Push settings. It reaches real people: confirm before sending.',
    requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['project'], properties: { project: { type: 'string' }, title: { type: 'string' }, body: { type: 'string' }, payload: { type: 'object' }, audience: { type: 'object', properties: { platform: { type: 'string', enum: ['ios', 'macos', 'all'] }, versions: { type: 'array', items: { type: 'string' } }, sandbox: { type: 'boolean' } } }, sendAt: { type: 'string', format: 'date-time' } } }, example: { project: 'p1', title: 'Version 1.4 is here', body: 'Tap to see what\'s new.', payload: { whatsNew: '1.4' }, audience: { platform: 'ios', sandbox: true } } } } },
    responses: { 200: { description: '`{ push }`: scheduled, and sending within moments when `sendAt` was left out.' }, 400: { description: 'No APNs key yet, or a field is wrong (the message says which).' }, 429: { description: 'More than 30 pushes an hour.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'marketing' })
  const body = await readObjectBody(event)
  const project = await requireProject(ctx, String(body.project || ''))
  await rateLimit(`sb:rl:pushsend:${project.id}`, LIMITS.pushSendsPerProject.limit, LIMITS.pushSendsPerProject.window)
  const row = await createPush(project, ctx.workspaceId, body, ctx.agentId)
  return { push: serializePush(row) }
})
