defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'getLeadFormResults', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Add up a questionnaire\'s responses',
    description: 'Every response of the form, added up field by field, in the form\'s order. Each field says how many responses answered it (`answered`); a `select` or `multiselect` how often each option was picked (`counts`, every option listed, 0 included), a `checkbox` how many said `true` and `false`, and a `number` its `stats` (min, median, mean, max) and its 50 most common `values`, most common first. Text answers are only counted: read them in the responses or the CSV.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: '`LeadFormResults`: `{ total, fields }`', content: { 'application/json': { schema: { '$ref': '#/components/schemas/LeadFormResults' } } } }, 404: { description: 'Not found.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event)
  const { row } = await scopedLeadForm(ctx, event)
  setHeader(event, 'Cache-Control', 'no-store')
  return await leadFormResults(row)
})
