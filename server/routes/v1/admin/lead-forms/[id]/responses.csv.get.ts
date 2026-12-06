defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'exportLeadFormResponses', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Download a questionnaire\'s responses as CSV',
    description: 'Every response, newest first, as an attachment: one row each, a column per field key (a `multiselect`\'s picks joined with `; `), then `createdAt` and `locale`. A cell that a spreadsheet would read as a formula starts with an apostrophe.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: 'The CSV', content: { 'text/csv': { schema: { type: 'string' } } } }, 404: { description: 'Not found.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event)
  const { row } = await scopedLeadForm(ctx, event)
  const csv = await leadFormResponsesCsv(row)
  setHeader(event, 'Content-Type', 'text/csv; charset=utf-8')
  setHeader(event, 'Content-Disposition', `attachment; filename="${String(row.get('key') || 'form')}-responses.csv"`)
  setHeader(event, 'Cache-Control', 'private, no-store')
  return csv
})
