import { readInstallId, readPushEvents } from '#shared/push'

defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'reportPushEvents', security: [],
    summary: 'Report what happened to notifications',
    description: 'Your app counts its notifications here, up to 50 events a call. `install` is the same random id it registers with. Each event is `{ action, push }` for a HelpBites push (its id is `hbPush` in the payload) or `{ action, kind, detail? }` for one of your app\'s own local notifications (`kind` up to 32 letters, digits, - and _, such as `comeBack`; `detail` up to 40 letters, digits and `._:-`, such as the feature or version it was about). `action` is `sent` (shown), `opened` (tapped), `tried` (the person used what it offered) or `closed` (dismissed without using it). `at` (ISO time or Unix seconds, up to 30 days back) puts an event on the day it happened, for events kept while offline. Events that do not fit are dropped, not refused; a push id that is not the project\'s is dropped, and so are new kinds past 200 different kind/detail pairs a day. Always `200`, so an app never retries what cannot be counted.',
    parameters: [{ name: 'pk', in: 'path', required: true, schema: { type: 'string' } }],
    requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['install', 'events'], properties: { install: { type: 'string' }, events: { type: 'array', items: { type: 'object', properties: { action: { type: 'string', enum: ['sent', 'opened', 'tried', 'closed'] }, push: { type: 'string' }, kind: { type: 'string' }, detail: { type: 'string' }, at: { type: 'string' } } } } } }, example: { install: '8f2c1d4e-6b1a-4c55-9d1e-3a7b9c0d2e4f', events: [{ action: 'opened', push: 'Xy12Ab34Cd' }, { action: 'sent', kind: 'comeBack', detail: 'glow' }] } } } },
    responses: { 200: { description: '`{ counted, dropped }`' }, 400: { description: 'No install id.' }, 404: { description: 'Unknown project.' }, 429: { description: 'Too many reports from this address or for this project.' } }
  }
})

export default defineEventHandler(async (event) => {
  await rateLimit(`sb:rl:pushevents:${clientIp(event) || 'ip'}`, LIMITS.pushEventsPerIp.limit, LIMITS.pushEventsPerIp.window)
  const project = await findProjectByPublicKey(getRouterParam(event, 'pk') || '')
  if (!project) throw createError({ statusCode: 404, statusMessage: 'Unknown project' })
  const body = await readObjectBody(event)
  const install = readInstallId(body.install)
  if (!install) throw createError({ statusCode: 400, statusMessage: 'install must be the random id the app registers with' })
  await rateLimit(`sb:rl:pushevents:p:${project.id}`, LIMITS.pushEventsPerProject.limit, LIMITS.pushEventsPerProject.window)
  const { events, dropped } = readPushEvents(body.events)
  const counted = await countPushEvents(project, install, events)
  return { counted, dropped: dropped + events.length - counted }
})
