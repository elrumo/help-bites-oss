defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'getLeadFormResults', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Add up a form\'s answers',
    description: 'Every answer of the form, added up field by field, in the form\'s order: a questionnaire\'s responses, or a sign-up form\'s leads (read back from their contacts, so a contact that was already there shows its own date and attributes). Each field says how many answered it (`answered`); a `select` or `multiselect` how often each option was picked (`counts`, every option listed, 0 included), a `checkbox` how many said `true` and `false`, a `number` its `stats` (min, median, mean, max) and its 50 most common `values`, and a `text`, `textarea` or `url` its 5 newest answers (`samples`). `overview` says when answers came in (`first`, `last`, `last7`, `prev7`, `last30`, `daily` for 30 days), in which languages, and how much of the form the average answer fills in (`completion`, 0 to 100). Read every written answer in the responses or the CSV.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: '`LeadFormResults`: `{ total, fields, overview }`', content: { 'application/json': { schema: { '$ref': '#/components/schemas/LeadFormResults' } } } }, 404: { description: 'Not found.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event)
  const { project, row } = await scopedLeadForm(ctx, event)
  setHeader(event, 'Cache-Control', 'no-store')
  return await leadFormResults(project, row)
})
