defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'updateLeadForm', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Edit a lead form',
    description: 'Only the keys sent change, and take effect at once. `kind` is `signup` or `survey` (a questionnaire); the fields are checked against the kind the form will have. `fields` is the full list, in order: a signup form always has one `email` field (added first when missing) and at most one `name`, and every other field\'s `key` is the contact attribute its answer is saved in; a questionnaire has no `name` or `file` field, its `email` is optional (an address given there also makes a lead, under the form\'s settings), and at least one field must be visible. A `multiselect` takes `options` like a `select` and its answer is a list of them (`required` means at least one). A `rating` takes `max` (3 to 10, default 10) and its answer is a whole number from 1 to it. `hidden: true` keeps a field off the embed, the hosted page and the Swift snippet: the site or the app sends its answer, it is never required, and a signup form\'s email cannot be hidden. `content`, `style` and `settings` merge key by key. `settings.confirmTemplate` must use `{{confirmUrl}}`; `settings.welcomeTemplate` and `settings.sequence` must exist in the project. `active: false` closes the form: its public URL answers 404. Changing `key` moves the public URL. A `file` field takes `accept` (`images`, `documents` or `any`) and `maxMB` (1 to 20), at most three per form, and needs S3 storage on the server. `locale` is the language the form is written in; `translations` (by language tag, each `{ content, fields: { <fieldId>: { label, placeholder, options } } }`) replace that language\'s words, and `null` removes a language. Words a translation leaves out show in the form\'s own language.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    requestBody: { content: { 'application/json': { schema: { type: 'object', example: { fields: [{ type: 'email', placeholder: 'you@example.com' }, { type: 'select', key: 'platform', label: 'Your phone', options: ['iPhone', 'Android'], required: true }], content: { title: 'Get early access', buttonLabel: 'Count me in' }, style: { layout: 'stacked', radius: 16 }, settings: { doubleOptIn: false, sequence: 'SEQUENCE_ID' } } } } } },
    responses: { 200: { description: '`{ form }`' }, 400: { description: 'Invalid value; every problem is listed.' }, 404: { description: 'Not found.' }, 409: { description: 'The key is taken.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'content' })
  const { project, row } = await scopedLeadForm(ctx, event)
  await updateLeadForm(project, row, (await readBody(event).catch(() => ({}))) || {})
  return { form: serializeLeadForm(project, row, await leadFormStats(project, row)) }
})
