import { beforeEach, describe, expect, test } from 'bun:test'
import { LEAD_FORM_LIMITS, leadFieldsOf, leadResponsesCsv, leadResultsOverview, leadReviewPrompt, readLeadSubmission, readMultiselect, tallyLeadResponses, validateLeadFields } from '../shared/leadForms'
import { storeLeadResponse } from '../server/utils/leadFormResponses'
import { leadFormPage, toPublicLeadForm } from '../server/utils/leadForms'

// Questionnaires (lead forms of kind `survey`): their fields, multiselect and
// hidden answers, what the responses add up to, the CSV, and one response per
// clientId. leadFormResponses.ts leans on nitro's auto-imports and Parse, so
// the store test stubs what it calls.

process.env.HELPBITES_SECRET = 'test-secret-that-is-at-least-32-characters-long'

const fake = (id: string, fields: Record<string, unknown>) => ({ id, get: (k: string) => fields[k] }) as any
const survey = (fields: unknown[]) => validateLeadFields(fields, 'survey').fields

describe('questionnaire fields', () => {
  test('no email is added, and a questionnaire has no name or file field', () => {
    const { fields, errors } = validateLeadFields([{ type: 'multiselect', key: 'likes', label: 'Likes', options: ['A', 'B'] }], 'survey')
    expect(errors).toEqual([])
    expect(fields.map(f => f.type)).toEqual(['multiselect'])
    expect(validateLeadFields([{ type: 'name' }, { type: 'text', key: 'q' }], 'survey').errors[0]).toContain('a questionnaire has no name field')
    expect(validateLeadFields([{ type: 'file' }, { type: 'text', key: 'q' }], 'survey').errors[0]).toContain('a questionnaire has no file field')
    expect(leadFieldsOf(fields, 'survey').map(f => f.type)).toEqual(['multiselect'])
    expect(leadFieldsOf(fields).map(f => f.type)).toEqual(['email', 'multiselect'])
  })

  test('a questionnaire email is an optional answer, and may be hidden', () => {
    const [email] = survey([{ type: 'email', hidden: true }, { type: 'text', key: 'q' }])
    expect(email).toMatchObject({ type: 'email', required: false, hidden: true })
    expect(survey([{ type: 'email', required: true }])[0]!.required).toBe(true)
  })

  test('hidden fields: never required, never a file or a signup email, and someone has to see something', () => {
    expect(validateLeadFields([{ type: 'text', key: 'ref', hidden: true, required: true }]).fields[1]).toMatchObject({ hidden: true, required: false })
    expect(validateLeadFields([{ type: 'email', hidden: true }]).errors[0]).toContain('the email field cannot be hidden')
    expect(validateLeadFields([{ type: 'file', hidden: true }]).errors[0]).toContain('a file field cannot be hidden')
    expect(validateLeadFields([{ type: 'text', key: 'ref', hidden: true }], 'survey').errors).toEqual(['A questionnaire needs at least one field people see'])
    expect(validateLeadFields([{ type: 'text', key: 'ref' }]).fields[1]!.hidden).toBe(false)
  })
})

describe('multiselect answers', () => {
  const fields = survey([{ type: 'multiselect', key: 'likes', label: 'Likes', options: ['Speed', 'Design', 'Price, value'], required: true }, { type: 'text', key: 'note' }])
  const read = (body: Record<string, unknown>) => readLeadSubmission(fields, body)

  test('a JSON list, a name sent once per ticked box, or a comma-separated text', () => {
    expect(read({ likes: ['Price, value', 'Speed'] }).submission.attributes).toEqual({ likes: ['Speed', 'Price, value'] })
    expect(read({ likes: ['Design', 'Design', 'Speed'] }).submission.attributes).toEqual({ likes: ['Speed', 'Design'] })
    expect(read({ likes: 'Design, Speed' }).submission.attributes).toEqual({ likes: ['Speed', 'Design'] })
    expect(read({ likes: 'Price, value' }).submission.attributes).toEqual({ likes: ['Price, value'] })
  })

  test('an answer that is no option, or none when one is required, is an error', () => {
    expect(read({ likes: ['Speed', 'Nope'] }).errors).toEqual(['Likes: pick one of the options'])
    expect(read({ likes: [] }).errors).toEqual(['Likes is required'])
    expect(read({}).errors).toEqual(['Likes is required'])
  })

  test('translated option words are understood, and other fields keep the first of a repeated name', () => {
    expect(readMultiselect(fields[0]!, ['Velocidad', 'Design'], { Velocidad: 'Speed' })).toEqual(['Speed', 'Design'])
    expect(readMultiselect(fields[0]!, 'Velocidad', { Velocidad: 'Speed' })).toEqual(['Speed'])
    expect(read({ likes: 'Speed', note: ['first', 'second'] }).submission.attributes).toEqual({ likes: ['Speed'], note: 'first' })
  })

  test('a hidden field keeps what the site sends, and nothing when it sends nothing', () => {
    const withRef = survey([{ type: 'text', key: 'q' }, { type: 'text', key: 'ref', hidden: true }])
    expect(readLeadSubmission(withRef, { q: 'Hi', ref: 'ad-7' }).submission.attributes).toEqual({ q: 'Hi', ref: 'ad-7' })
    expect(readLeadSubmission(withRef, { q: 'Hi' })).toEqual({ submission: { email: '', name: '', attributes: { q: 'Hi' }, bot: false }, errors: [] })
  })
})

describe('"Other" and the most choices', () => {
  const fields = survey([
    { type: 'multiselect', key: 'likes', label: 'Likes', options: ['Speed', 'Design', 'Price'], other: true, maxChoices: 2 },
    { type: 'select', key: 'role', label: 'Role', options: ['Founder', 'Developer'], other: true },
    { type: 'select', key: 'plan', label: 'Plan', options: ['Free', 'Pro'] }
  ])
  const read = (body: Record<string, unknown>) => readLeadSubmission(fields, body)

  test('only choices keep the switches; maxChoices is a multiselect\'s, from 0 to the option limit', () => {
    expect(fields.map(f => [f.other, f.maxChoices])).toEqual([[true, 2], [true, 0], [false, 0]])
    expect(survey([{ type: 'text', key: 'q', other: true, maxChoices: 3 }])[0]).toMatchObject({ other: false, maxChoices: 0 })
    expect(validateLeadFields([{ type: 'multiselect', key: 'm', label: 'M', options: ['A'], maxChoices: 21 }], 'survey').errors[0]).toContain('maxChoices')
    expect(validateLeadFields([{ type: 'multiselect', key: 'm', label: 'M', options: ['A'], maxChoices: 1.5 }], 'survey').errors[0]).toContain('maxChoices')
    expect(leadFieldsOf([{ ...fields[0]!, maxChoices: '3' as any }], 'survey')[0]!.maxChoices).toBe(3)
  })

  test('an own answer is kept after the options, once, and counts toward the most', () => {
    expect(read({ likes: ['My own', 'Speed'] }).submission.attributes).toEqual({ likes: ['Speed', 'My own'] })
    expect(read({ likes: ['One', 'Two'] }).errors).toEqual(['Likes: pick one of the options'])
    expect(read({ likes: ['Speed', 'Design', 'Mine'] }).errors).toEqual(['Likes: pick up to 2'])
    expect(read({ likes: ['Speed', 'Design'] }).errors).toEqual([])
  })

  test('a select takes typed words with "Other", the first filled-in value of a plain form, and options without', () => {
    expect(read({ role: 'Designer' }).submission.attributes).toEqual({ role: 'Designer' })
    expect(read({ role: ['', 'Designer'] }).submission.attributes).toEqual({ role: 'Designer' })
    expect(read({ role: ['Founder', ''] }).submission.attributes).toEqual({ role: 'Founder' })
    expect(read({ plan: 'Team' }).errors).toEqual(['Plan: pick one of the options'])
    expect(String(read({ role: 'x'.repeat(500) }).submission.attributes.role).length).toBe(LEAD_FORM_LIMITS.text)
  })

  test('own answers add up as "other", with the newest in samples', () => {
    const [likes, role] = tallyLeadResponses(fields, [{ likes: ['Speed', 'Fast sync'] }, { likes: ['Design'], role: 'Designer' }, { role: 'Founder' }]).fields
    expect(likes).toMatchObject({ answered: 2, counts: { Speed: 1, Design: 1, Price: 0 }, other: 1, samples: ['Fast sync'] })
    expect(role).toMatchObject({ answered: 2, counts: { Founder: 1, Developer: 0 }, other: 1, samples: ['Designer'] })
  })

  test('the hosted page draws an "Other" box under the same name, and the limit', () => {
    const project = fake('p1', { name: 'Acme', publicKey: 'pk_1', settings: {} })
    const row = fake('lf1', { key: 'q', name: 'Q', kind: 'survey', active: true, fields, content: {}, style: {}, settings: {}, translations: {}, locale: 'en' })
    const html = leadFormPage(project, row, { values: { role: 'Designer' } })
    expect(html).toContain('Pick up to 2')
    expect(html.match(/<input type="text" name="likes"/g)?.length).toBe(1)
    expect(html).toContain('<input type="text" name="role" value="Designer"')
    expect(html).toContain('<select name="role">')
    expect(toPublicLeadForm(project, row).words).toEqual({ other: 'Other', otherPlaceholder: expect.any(String), pickUpTo: 'Pick up to {max}' })
  })
})

describe('the overview and the AI review prompt', () => {
  const fields = survey([
    { type: 'email', key: 'email' },
    { type: 'select', key: 'role', label: 'Role', options: ['Founder', 'Developer'] },
    { type: 'textarea', key: 'missing', label: 'Missing' }
  ])
  const now = new Date('2026-12-13T12:00:00Z')
  const day = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString()
  const rows = [
    { answers: { email: 'ada@example.com', role: 'Founder', missing: 'Offline mode' }, locale: 'es', createdAt: day(0) },
    { answers: { role: 'Developer' }, locale: 'en', createdAt: day(2) },
    { answers: { role: 'Founder' }, locale: 'es', createdAt: day(9) },
    { answers: {}, locale: '', createdAt: day(40) }
  ]

  test('weeks, days, languages and how much of the form an answer fills in', () => {
    const o = leadResultsOverview(fields, rows, now)!
    expect(o).toMatchObject({ first: day(40), last: day(0), last7: 2, prev7: 1, last30: 3 })
    expect(o.daily).toHaveLength(30)
    expect(o.daily.at(-1)).toBe(1)
    expect(o.daily.at(-3)).toBe(1)
    // An answer with no language counts too: the panel shows it as "not sent".
    expect(o.locales).toEqual([{ locale: 'es', count: 2 }, { locale: '', count: 1 }, { locale: 'en', count: 1 }])
    expect(o.completion).toBe(Math.round((3 / 3 + 1 / 3 + 1 / 3 + 0) / 4 * 100))
  })

  test('the prompt has the totals and the answers, never an email, and asks for the language', () => {
    const results = tallyLeadResponses(fields, rows.map(r => r.answers))
    const prompt = leadReviewPrompt({ name: 'Beta survey', kind: 'survey', fields } as any, results, rows, 'es')
    expect(prompt).toContain('Offline mode')
    expect(prompt).toContain('Founder')
    expect(prompt).not.toContain('ada@example.com')
    expect(prompt.trim().endsWith('Write the review in es.')).toBe(true)
  })
})

describe('results and CSV', () => {
  const fields = survey([
    { type: 'multiselect', key: 'likes', label: 'Likes', options: ['Speed', 'Design', 'Price'] },
    { type: 'checkbox', key: 'agree', label: 'Agree' },
    { type: 'number', key: 'seats', label: 'Seats' },
    { type: 'text', key: 'note', label: 'Note' }
  ])

  test('options count every pick (0 included, a removed option after), numbers their spread', () => {
    const results = tallyLeadResponses(fields, [{ likes: ['Speed', 'Design'], agree: true, seats: 3 }, { likes: ['Speed'], agree: false, seats: 5 }, { likes: ['Gone'], seats: 3 }, {}])
    expect(results.total).toBe(4)
    const [likes, agree, seats, note] = results.fields
    expect(likes).toMatchObject({ key: 'likes', answered: 3, counts: { Speed: 2, Design: 1, Price: 0, Gone: 1 } })
    expect(Object.keys(likes!.counts!)).toEqual(['Speed', 'Design', 'Price', 'Gone'])
    expect(agree).toMatchObject({ answered: 2, counts: { true: 1, false: 1 } })
    expect(seats).toMatchObject({ answered: 3, stats: { min: 3, max: 5, median: 3 }, values: [{ value: 3, count: 2 }, { value: 5, count: 1 }] })
    expect(seats!.stats!.mean).toBeCloseTo(11 / 3)
    expect(note).toEqual({ id: note!.id, key: 'note', type: 'text', label: 'Note', answered: 0 })
    expect(tallyLeadResponses(fields, []).fields[2]!.stats).toBeUndefined()
  })

  test('the CSV has a column per field, joins a multiselect and never starts a formula', () => {
    const csv = leadResponsesCsv(fields, [
      { id: 'r2', formId: 'lf1', answers: { likes: ['Speed', 'Design'], note: '=HYPERLINK("x")', seats: -2 }, locale: 'es', createdAt: '2026-12-02T00:00:00.000Z' },
      { id: 'r1', formId: 'lf1', answers: { agree: true, note: 'a, b' }, locale: '', createdAt: '2026-12-01T00:00:00.000Z' }
    ])
    expect(csv).toBe([
      'likes,agree,seats,note,createdAt,locale',
      `Speed; Design,,-2,"'=HYPERLINK(""x"")",2026-12-02T00:00:00.000Z,es`,
      ',true,,"a, b",2026-12-01T00:00:00.000Z,',
      ''
    ].join('\r\n'))
  })
})

describe('storing a response', () => {
  type Row = { className: string, fields: Record<string, unknown>, get: (key: string) => unknown }
  const g = globalThis as Record<string, any>
  let rows: Row[] = []

  class Query {
    private equal: [string, unknown][] = []
    constructor(private className: string) {}
    equalTo(field: string, value: unknown) { this.equal.push([field, value]); return this }
    private matches() { return rows.filter(row => row.className === this.className && this.equal.every(([field, value]) => row.get(field) === value)) }
    async first() { return this.matches()[0] }
    async count() { return this.matches().length }
  }
  class Response {
    className = 'LeadFormResponse'
    fields: Record<string, unknown> = {}
    set(key: string, value: unknown) { this.fields[key] = value }
    get(key: string) { return this.fields[key] }
    async save() { rows.push(this) }
  }

  const project = { id: 'p1' } as any
  const form = { id: 'lf1' } as any
  const store = (clientId: string) => storeLeadResponse(project, form, { answers: { likes: ['Speed'] }, locale: 'es', clientId }, 'This form is closed')

  beforeEach(() => {
    rows = []
    g.useParse = () => ({ Query, Object: { extend: () => Response } })
    g.MASTER = { useMasterKey: true }
  })

  test('a retry with the same clientId keeps nothing new', async () => {
    await store('c-1')
    await store('c-1')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.fields).toEqual({ project, form, answers: { likes: ['Speed'] }, locale: 'es', clientId: 'c-1' })
    await store('')
    await store('')
    expect(rows).toHaveLength(3)
    expect('clientId' in rows[2]!.fields).toBe(false)
  })

  test('a full form answers 402 with its closed words', async () => {
    const full = { className: 'LeadFormResponse', fields: {}, get: (key: string) => (key === 'form' ? form : undefined) }
    rows = Array.from({ length: LEAD_FORM_LIMITS.responses }, () => full)
    await expect(store('c-2')).rejects.toMatchObject({ statusCode: 402, statusMessage: 'This form is closed' })
  })
})

describe('the hosted questionnaire', () => {
  const project = fake('p1', { name: 'Acme', publicKey: 'pk_1' })
  const fields = survey([{ type: 'multiselect', key: 'likes', label: 'Likes', options: ['Speed', 'Design'] }, { type: 'text', key: 'ref', hidden: true }])
  const row = fake('lf1', { key: 'poll', name: 'Poll', kind: 'survey', fields, content: { title: 'Poll', successMessage: 'Thanks!', confirmMessage: 'Check your inbox' }, settings: { doubleOptIn: true } })

  test('ticks a box per option, sends a hidden answer back and asks for no email', () => {
    const html = leadFormPage(project, row, { values: { likes: ['Design'], ref: 'ad-7' } })
    expect(html).toContain('<fieldset class="choices">')
    expect(html).toContain('<input type="checkbox" name="likes" value="Design" checked>')
    expect(html).toContain('<input type="checkbox" name="likes" value="Speed">')
    expect(html).toContain('<input type="hidden" name="ref" value="ad-7">')
    expect(html).not.toContain('name="email"')
    expect(leadFormPage(project, row, { sent: true })).toContain('Thanks!')
  })

  test('the public form says its kind and never asks to confirm an email', () => {
    expect(toPublicLeadForm(project, row)).toMatchObject({ kind: 'survey', doubleOptIn: false })
  })
})
