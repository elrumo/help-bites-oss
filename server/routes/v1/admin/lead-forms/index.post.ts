defineRouteMeta({
  openAPI: {
    tags: ['Lead forms'], operationId: 'createLeadForm', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Create a lead form',
    description: 'A waitlist or interest form, or a questionnaire, active at once. `kind` is `signup` (the default: everyone who sends it becomes a contact) or `survey` (a questionnaire: its answers are kept as responses; it starts from two sample questions and ignores `preset`; nobody becomes a contact and no segment is made unless it has an `email` field, whose addresses become leads). `preset` starts a signup form from `email` (one email box and a button on one row, the default), `waitlist` (email and name) or `detailed` (email, name, company, role, a question); anything you send (`fields`, `content`, `style`, `settings`) replaces the preset\'s. `key` is the name sites ask for it by (lowercase letters, digits and dashes); left out, it is made from `name`. A segment of a signup form\'s leads is made with it, and with the project\'s first one an "All leads" segment. A project has at most 50 forms.',
    requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['project'], example: { project: 'p1', name: 'Launch waitlist', preset: 'waitlist', settings: { doubleOptIn: true, welcomeTemplate: 'waitlist-welcome', tags: ['waitlist'] } } }, examples: { survey: { summary: 'A questionnaire', value: { project: 'p1', name: 'Beta survey', key: 'beta-survey', kind: 'survey', fields: [{ type: 'multiselect', key: 'likes', label: 'What do you like?', options: ['raw', 'speed', 'looks'], required: true }, { type: 'number', key: 'price', label: 'What would you pay once?' }, { type: 'text', key: 'app_version', hidden: true }] } } } } } },
    responses: { 200: { description: '`{ form }`' }, 400: { description: 'Invalid value.' }, 409: { description: 'The key is taken.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'content' })
  const body = (await readBody(event).catch(() => ({}))) || {}
  const project = await leadFormProject(ctx, event, body)
  const row = await createLeadForm(project, body)
  return { form: serializeLeadForm(project, row) }
})
