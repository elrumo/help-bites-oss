// End-to-end check of questionnaires against a running stack: a rating field,
// and a survey's email field making a lead. Answers without an address stay
// anonymous; one with an address makes a pending contact (double opt-in),
// tagged and linked from the response; erasing that contact keeps the answers
// without the address. Creates its own project, so any test stack will do.
//
//   AGENT_USER=… AGENT_PASS=… BASE=http://localhost:3100 bun scripts/smoke-forms.mjs
//
// On a fresh stack with no agent yet, it signs up the first one with those.

const BASE = (process.env.BASE || 'http://localhost:3100').replace(/\/+$/, '')
const AGENT_USER = process.env.AGENT_USER || ''
const AGENT_PASS = process.env.AGENT_PASS || ''
if (!AGENT_USER || !AGENT_PASS) {
  console.error('Set AGENT_USER and AGENT_PASS to an operator account on the stack under test.')
  process.exit(2)
}

async function call(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: res.status, json: await res.json().catch(() => ({})) }
}
async function api(path, options) {
  const { status, json } = await call(path, options)
  if (status >= 300) throw new Error(`${options?.method || 'GET'} ${path} → ${status} ${json.statusMessage || json.message || ''}`)
  return json
}
function assert(cond, label) {
  if (!cond) throw new Error(`FAIL: ${label}`)
  console.log(`ok  ${label}`)
}

let session = await call('/v1/admin/login', { method: 'POST', body: { username: AGENT_USER, password: AGENT_PASS } })
if (session.status >= 300) session = await call('/v1/admin/setup', { method: 'POST', body: { username: AGENT_USER, password: AGENT_PASS } })
const token = session.json.sessionToken
assert(typeof token === 'string' && token.length > 0, 'agent signed in')

const { project } = await api('/v1/admin/projects', { token, method: 'POST', body: { name: `Forms smoke ${Date.now()}`, siteUrl: 'https://example.test', allowedOrigins: ['https://example.test'] } })
const { form } = await api('/v1/admin/lead-forms', {
  token, method: 'POST', body: {
    project: project.id, name: 'Beta survey', key: 'beta-survey', kind: 'survey',
    fields: [
      { type: 'rating', key: 'happiness', label: 'How happy are you?' },
      { type: 'rating', key: 'stars', label: 'Stars', max: 5 },
      { type: 'email', label: 'Your email' },
      { type: 'text', key: 'app_version', hidden: true }
    ],
    settings: { tags: ['beta'] }
  }
})
assert(form.fields[0].max === 10 && form.fields[1].max === 5 && form.settings.doubleOptIn === true, 'a survey with ratings out of 10 and 5, double opt-in on')

const { form: pub } = await api(`/v1/forms/${project.publicKey}/beta-survey`)
assert(pub.fields.find(f => f.key === 'happiness')?.max === 10 && pub.doubleOptIn === true, 'the public form has the max and asks to confirm')

const send = body => call(`/v1/forms/${project.publicKey}/beta-survey`, { method: 'POST', body })
for (const bad of [0, 11, 7.5, 'x']) {
  const { status, json } = await send({ happiness: bad })
  assert(status === 400 && String(json.statusMessage || json.message).includes('pick a number from 1 to 10'), `a rating of ${JSON.stringify(bad)} is refused`)
}
assert((await send({ stars: 6 })).status === 400, 'a rating past its own max is refused')

const anonymous = await send({ happiness: 3, app_version: '0.9' })
assert(anonymous.status === 202 && anonymous.json.pending === false, 'answers without an address are kept and ask for nothing')

const email = `ana+${Date.now()}@example.test`
const withEmail = await send({ happiness: 8, stars: 4, email, clientId: 'device-1' })
assert(withEmail.status === 202 && withEmail.json.pending === true, 'answers with an address ask to confirm it')
assert((await send({ happiness: 8, stars: 4, email, clientId: 'device-1' })).status === 202, 'a retry is accepted')

const { contacts } = await api(`/v1/contacts?project=${project.id}&email=${encodeURIComponent(email)}`, { token })
const lead = contacts[0]
assert(lead && lead.subscription === 'pending' && lead.tags.includes('beta') && lead.leadForms.includes(form.id), 'the address became a pending lead, tagged and from this form')

const { responses, total } = await api(`/v1/admin/lead-forms/${form.id}/responses?project=${project.id}`, { token })
assert(total === 2, 'two responses kept (the retry kept nothing new)')
const linked = responses.find(r => r.answers.email === email)
const plain = responses.find(r => !r.answers.email)
assert(linked?.contactId === lead.id && linked.answers.happiness === 8, 'the response with the address links to the lead')
assert(plain && !('contactId' in plain) && plain.answers.app_version === '0.9', 'the one without stays anonymous')

const { results } = await api(`/v1/admin/lead-forms/${form.id}/results?project=${project.id}`, { token }).then(r => ({ results: r.results || r }))
const happiness = results.fields.find(f => f.key === 'happiness')
assert(happiness.counts['3'] === 1 && happiness.counts['8'] === 1 && happiness.counts['10'] === 0 && happiness.stats.mean === 5.5, 'results count each score and average them')

await api(`/v1/contacts/${lead.id}?project=${project.id}`, { token, method: 'DELETE' })
const after = await api(`/v1/admin/lead-forms/${form.id}/responses?project=${project.id}`, { token })
const kept = after.responses.find(r => r.id === linked.id)
assert(after.total === 2 && kept && !('contactId' in kept) && !('email' in kept.answers) && kept.answers.happiness === 8, 'erasing the lead keeps its answers, without the address')

await api(`/v1/admin/projects/${project.id}`, { token, method: 'DELETE' }).catch(error => console.log(`(left the project: ${error.message})`))
console.log('forms smoke passed')
