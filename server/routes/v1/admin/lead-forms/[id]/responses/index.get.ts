defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'listLeadFormResponses', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'List a questionnaire\'s responses',
    description: 'The responses a questionnaire (a lead form of kind `survey`) has kept, newest first, a page at a time: each its `answers` by field key (a `multiselect`\'s is the list of options picked), the `locale` the person used and when. `total` counts them all. A signup form has none: its people are contacts.',
    parameters: [
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } },
      { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } }
    ],
    responses: { 200: { description: '`{ responses: [LeadFormResponse], total }`', content: { 'application/json': { schema: { type: 'object', properties: { responses: { type: 'array', items: { '$ref': '#/components/schemas/LeadFormResponse' } }, total: { type: 'integer' } } } } } }, 404: { description: 'Not found.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event)
  const { row } = await scopedLeadForm(ctx, event)
  const query = getQuery(event)
  setHeader(event, 'Cache-Control', 'no-store')
  return await listLeadResponses(row, Number(query.offset) || 0, Number(query.limit) || 50)
})
