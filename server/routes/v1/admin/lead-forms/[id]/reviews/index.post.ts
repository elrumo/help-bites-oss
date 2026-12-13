defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'reviewLeadForm', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Review a form\'s answers with AI',
    description: 'The AI reads every answer\'s totals and the newest 300 answers one by one (emails, names and phone numbers are left out) and writes, in Markdown, what stands out, the themes in written answers, what is worth acting on and what to change in the form. The review is saved, dated, next to the earlier ones (GET lists them; a form keeps its newest 50). Written in `locale` (default en). Uses the workspace\'s AI provider, or the server\'s gateway (metered in AI credits).',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { locale: { type: 'string', description: 'The language to write in, a tag such as `en` or `es`.' } }, example: { locale: 'en' } } } } },
    responses: { 200: { description: '`{ review: LeadFormReview }`', content: { 'application/json': { schema: { type: 'object', properties: { review: { '$ref': '#/components/schemas/LeadFormReview' } } } } } }, 400: { description: 'The form has no answers yet.' }, 402: { description: 'The workspace has used this month\'s AI credits.' }, 404: { description: 'Not found.' }, 429: { description: 'Too many requests.' }, 501: { description: 'No AI provider is configured.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'content' })
  const { project, row } = await scopedLeadForm(ctx, event)
  const body = (await readBody(event).catch(() => ({}))) as { locale?: unknown } | null
  return { review: await reviewLeadForm(ctx, project, row, body?.locale) }
})
