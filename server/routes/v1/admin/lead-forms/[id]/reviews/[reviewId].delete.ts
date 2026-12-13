defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'deleteLeadFormReview', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Delete a saved AI review',
    description: 'Removes one saved AI review of the form\'s answers for good. The answers stay.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'reviewId', in: 'path', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: 'Deleted.' }, 404: { description: 'No such form, or no such review of it.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'content' })
  const { row } = await scopedLeadForm(ctx, event)
  await deleteLeadReview(row, getRouterParam(event, 'reviewId') || '')
  return { ok: true }
})
