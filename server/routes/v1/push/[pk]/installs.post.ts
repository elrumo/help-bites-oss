import { readPushInstall } from '#shared/push'

defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'registerPushInstall', security: [],
    summary: 'Register an app install for push',
    description: 'What your app sends each time it gets a device token from Apple (every launch is fine). `install` is a random id the app makes once and keeps (8 to 64 letters, digits, - and _): never a user id, never the device\'s identifier. `token` is the APNs device token in hex, `platform` `ios` or `macos`, `sandbox` true for a development build (its token only works with Apple\'s sandbox), `appVersion`, `build` and `locale` let you target a push. Nothing personal is stored. A token that moves to a new install id leaves the old one. The project needs its APNs key in Push settings before a push can go out, not to register.',
    parameters: [{ name: 'pk', in: 'path', required: true, schema: { type: 'string' }, description: 'The project\'s public key' }],
    requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['install', 'token', 'platform'], properties: { install: { type: 'string' }, token: { type: 'string' }, platform: { type: 'string', enum: ['ios', 'macos'] }, sandbox: { type: 'boolean' }, appVersion: { type: 'string' }, build: { type: 'string' }, locale: { type: 'string' } } }, example: { install: '8f2c1d4e-6b1a-4c55-9d1e-3a7b9c0d2e4f', token: 'a1b2…', platform: 'ios', sandbox: false, appVersion: '1.4.0', build: '212', locale: 'en-GB' } } } },
    responses: { 200: { description: '`{ registered: true, created }`' }, 400: { description: 'A field is not what the API expects (the message says which).' }, 404: { description: 'Unknown project.' }, 429: { description: 'Too many registrations from this address or for this project.' } }
  }
})

export default defineEventHandler(async (event) => {
  await rateLimit(`sb:rl:pushinstall:${clientIp(event) || 'ip'}`, LIMITS.pushInstallsPerIp.limit, LIMITS.pushInstallsPerIp.window)
  const project = await findProjectByPublicKey(getRouterParam(event, 'pk') || '')
  if (!project) throw createError({ statusCode: 404, statusMessage: 'Unknown project' })
  const { install, error } = readPushInstall(await readObjectBody(event))
  if (!install) throw createError({ statusCode: 400, statusMessage: error })
  await rateLimit(`sb:rl:pushinstall:p:${project.id}`, LIMITS.pushInstallsPerProject.limit, LIMITS.pushInstallsPerProject.window)
  const { created } = await registerPushInstall(project, install)
  return { registered: true, created }
})
