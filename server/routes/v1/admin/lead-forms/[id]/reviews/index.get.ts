defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'listLeadFormReviews', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'List a form\'s saved AI reviews',
    description: 'The AI reviews of the form\'s answers that were run and kept, newest first (a form keeps its newest 50): each its Markdown `text`, how many answers it covered (`count`), the language it is written in and when it ran (`createdAt`). Reads saved text only; nothing is generated (that is POST).',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: '`{ reviews: LeadFormReview[] }`', content: { 'application/json': { schema: { type: 'object', properties: { reviews: { type: 'array', items: { '$ref': '#/components/schemas/LeadFormReview' } } } } } } }, 404: { description: 'Not found.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event)
  const { row } = await scopedLeadForm(ctx, event)
  setHeader(event, 'Cache-Control', 'no-store')
  return { reviews: await listLeadReviews(row) }
})
