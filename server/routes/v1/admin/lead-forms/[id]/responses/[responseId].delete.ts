defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'deleteLeadFormResponse', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Delete a questionnaire response',
    description: 'Removes one response for good: it leaves the list, the results and the CSV.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'responseId', in: 'path', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: 'Deleted.' }, 404: { description: 'No such form, or no such response of it.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'content' })
  const { row } = await scopedLeadForm(ctx, event)
  await deleteLeadResponse(row, getRouterParam(event, 'responseId') || '')
  return { ok: true }
})
