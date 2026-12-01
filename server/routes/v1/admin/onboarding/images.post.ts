defineRouteMeta({
  openAPI: {
    tags: ['Onboarding'], operationId: 'uploadOnboardingImage', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Upload a picture or video for an onboarding step',
    description: 'Multipart fields `project` and `file`: a picture (PNG, JPEG, GIF or WebP, up to 8 MB) or a video (MP4 or MOV, up to 100 MB), and optionally `compress` (`true`: re-encode a picture smaller as WebP; default off). Returns the stored file `{ url, mime, size }` (and `compressed`, `originalSize` when asked); put a picture\'s url in a step\'s `imageUrl` and a video\'s in its `videoUrl`. It counts against the workspace\'s storage.',
    responses: { 200: { description: '`{ url, mime, size }`' }, 400: { description: 'Missing project or file.' }, 402: { description: 'The workspace\'s storage is full.' }, 413: { description: 'A picture over 8 MB or a video over 100 MB.' }, 415: { description: 'Not an accepted picture or video type.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'content' })
  const parts = (await readMultipartFormData(event)) || []
  const projectId = parts.find(p => p.name === 'project')?.data?.toString('utf8') || ''
  const file = parts.find(p => p.name === 'file' && p.data?.length)
  if (!projectId || !file) throw createError({ statusCode: 400, statusMessage: 'Send multipart fields "file" and "project"' })
  const project = await requireProject(ctx, projectId)
  const data = Buffer.from(file.data)
  if (videoMimeOf(data)) return await storeOnboardingVideo(data, project.id || '', ctx.workspaceId)
  return storeAttachment(Buffer.from(file.data), project.id || '', 'onboarding', ctx.workspaceId, { compress: await wantsCompression(event) })
})
