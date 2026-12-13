import { readInstallId } from '#shared/push'

defineRouteMeta({
  openAPI: {
    tags: ['Push'], operationId: 'forgetPushInstall', security: [],
    summary: 'Forget an app install',
    description: 'Send it when the person turns your notifications off: HelpBites forgets the install and its token, and no push reaches it until it registers again. Safe to repeat.',
    parameters: [{ name: 'pk', in: 'path', required: true, schema: { type: 'string' } }, { name: 'install', in: 'path', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: '`{ forgotten }`: whether there was one.' }, 400: { description: 'Not an install id.' }, 404: { description: 'Unknown project.' } }
  }
})

export default defineEventHandler(async (event) => {
  await rateLimit(`sb:rl:pushinstall:${clientIp(event) || 'ip'}`, LIMITS.pushInstallsPerIp.limit, LIMITS.pushInstallsPerIp.window)
  const project = await findProjectByPublicKey(getRouterParam(event, 'pk') || '')
  if (!project) throw createError({ statusCode: 404, statusMessage: 'Unknown project' })
  const install = readInstallId(getRouterParam(event, 'install'))
  if (!install) throw createError({ statusCode: 400, statusMessage: 'Not an install id' })
  return { forgotten: await forgetPushInstall(project, install) }
})
