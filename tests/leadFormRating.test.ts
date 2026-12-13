import { beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { leadFieldsOf, leadFormTexts, leadFormWords, leadOptionAliases, localizeLeadForm, makesLeads, readLeadSubmission, surveyForm, tallyLeadResponses, validateLeadFields } from '../shared/leadForms'
import { forgetLeadResponses, linkLeadResponse, serializeLeadResponse, storeLeadResponse } from '../server/utils/leadFormResponses'
import { afterSignupUrl, leadFormPage, serializeLeadForm, toPublicLeadForm } from '../server/utils/leadForms'

// Rating fields (a whole number from 1 to the field's max) and questionnaires
// that make leads: a survey with an email field that gets an address links
// the response to the contact it made; one without stays anonymous.

process.env.HELPBITES_SECRET = 'test-secret-that-is-at-least-32-characters-long'

const fake = (id: string, fields: Record<string, unknown>) => ({ id, get: (k: string) => fields[k] }) as any
const survey = (fields: unknown[]) => validateLeadFields(fields, 'survey')

describe('a rating field', () => {
  test('is out of 10 unless told, and its max is a whole number from 3 to 10', () => {
    const { fields, errors } = survey([{ type: 'rating', key: 'happiness', label: 'How happy are you?' }, { type: 'rating', key: 'stars', max: 5 }])
    expect(errors).toEqual([])
    expect(fields.map(f => [f.key, f.max, f.placeholder])).toEqual([['happiness', 10, ''], ['stars', 5, '']])
    expect(survey([{ type: 'rating', key: 'r', max: 2 }]).errors[0]).toContain('max is a whole number from 3 to 10')
    expect(survey([{ type: 'rating', key: 'r', max: 11 }]).errors[0]).toContain('max is a whole number from 3 to 10')
    expect(survey([{ type: 'rating', key: 'r', max: 4.5 }]).errors[0]).toContain('max is a whole number from 3 to 10')
    // Stored rows are read leniently: a bad max becomes one that works, other types have none.
    expect(leadFieldsOf([{ type: 'rating', key: 'r', max: 40 }, { type: 'rating', key: 's' }, { type: 'number', key: 'n', max: 7 }], 'survey').map(f => f.max)).toEqual([10, 10, 0])
  })

  test('takes a whole number from 1 to max, as a number or as form text', () => {
    const { fields } = survey([{ type: 'rating', key: 'happiness', label: 'Happy' }, { type: 'rating', key: 'stars', label: 'Stars', max: 5, required: true }])
    const read = (body: Record<string, unknown>) => readLeadSubmission(fields, body)
    expect(read({ happiness: 8, stars: 5 })).toMatchObject({ errors: [], submission: { attributes: { happiness: 8, stars: 5 } } })
    expect(read({ happiness: '10', stars: '1' }).submission.attributes).toEqual({ happiness: 10, stars: 1 })
    expect(read({ stars: 3 }).submission.attributes).toEqual({ stars: 3 })
    for (const bad of [0, 11, 8.5, -1, 'eight', '8.0', true, '0x8']) expect(read({ happiness: bad, stars: 3 }).errors).toEqual(['Happy: pick a number from 1 to 10'])
    expect(read({ happiness: 6 }).errors).toEqual(['Stars is required'])
    expect(read({ happiness: 6, stars: 6 }).errors).toEqual(['Stars: pick a number from 1 to 5'])
    expect(readLeadSubmission(fields, { happiness: 0, stars: 2 }, { words: leadFormWords('es') }).errors).toEqual(['Happy: elige un número del 1 al 10'])
  })

  test('adds up to a count per score (0 included), the average and the spread', () => {
    const { fields } = survey([{ type: 'rating', key: 'stars', label: 'Stars', max: 5 }])
    const [stars] = tallyLeadResponses(fields, [{ stars: 5 }, { stars: 4 }, { stars: 5 }, {}, { stars: 9 }]).fields
    expect(stars).toMatchObject({ answered: 4, counts: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2, 9: 1 }, stats: { min: 4, max: 9 } })
    expect(Object.keys(stars!.counts!)).toEqual(['1', '2', '3', '4', '5', '9'])
    expect(stars!.stats!.mean).toBeCloseTo(23 / 4)
    expect(stars!.values).toBeUndefined()
    expect(tallyLeadResponses(fields, []).fields[0]).toMatchObject({ answered: 0, counts: { 1: 0, 5: 0 } })
  })
})

describe('words for options', () => {
  const [likes] = survey([{ type: 'multiselect', key: 'likes', label: 'Likes', options: ['raw', ' ', 'raw', 'apple-photos', 'speed'], labels: ['Raw editing', 'x', 'y', 'Editing Apple Photos', 'speed'] }]).fields

  test('each option keeps the words sent at its position; a dropped option takes its words along', () => {
    expect(likes!.options).toEqual(['raw', 'apple-photos', 'speed'])
    expect(likes!.labels).toEqual(['Raw editing', 'Editing Apple Photos', ''])
    expect(survey([{ type: 'select', key: 's', options: ['a', 'b'] }]).fields[0]!.labels).toEqual([])
    expect(survey([{ type: 'select', key: 's', options: ['a'], labels: ['a'] }]).fields[0]!.labels).toEqual([])
    expect(leadFieldsOf([{ type: 'text', key: 't', labels: ['x'] }], 'survey')[0]!.labels).toEqual([])
  })

  test('people see the words, the answer keeps the value, and the words are understood when sent', () => {
    expect(localizeLeadForm(surveyForm().content, [likes!], undefined).fields[0]!.optionLabels).toEqual(['Raw editing', 'Editing Apple Photos', 'speed'])
    const es = { content: {}, fields: { [likes!.id]: { options: ['Edición raw'] } } } as any
    expect(localizeLeadForm(surveyForm().content, [likes!], es).fields[0]!.optionLabels).toEqual(['Edición raw', 'Editing Apple Photos', 'speed'])
    const aliases = leadOptionAliases([likes!], { es })
    expect(readLeadSubmission([likes!], { likes: ['Raw editing', 'Edición raw', 'speed'] }, { aliases }).submission.attributes).toEqual({ likes: ['raw', 'speed'] })
    expect(leadFormTexts(surveyForm().content, [likes!])[`${likes!.id}.options.0`]).toBe('Raw editing')
  })
})

describe('the hosted page and the public form', () => {
  const project = fake('p1', { name: 'Acme', publicKey: 'pk_1' })
  const fields = survey([{ type: 'rating', key: 'happiness', label: 'How happy?', max: 5 }, { type: 'email', label: 'Your email' }]).fields
  const base = { ...surveyForm(), settings: { doubleOptIn: true, confirmTemplate: '', welcomeTemplate: '', sequence: '', tags: [], redirectUrl: '' } }
  const row = fake('lf1', { key: 'poll', name: 'Poll', kind: 'survey', fields, content: base.content, settings: base.settings })

  test('a rating is a row of radios, the one sent back ticked', () => {
    const html = leadFormPage(project, row, { values: { happiness: '4' } })
    expect(html).toContain('<fieldset class="rating"><legend>How happy? <small>')
    expect(html).toContain('<input type="radio" name="happiness" value="4" checked>')
    expect(html).toContain('<input type="radio" name="happiness" value="5">')
    expect(html).not.toContain('value="6"')
  })

  test('the public form has the max, and asks to confirm only because there is an email field', () => {
    const form = toPublicLeadForm(project, row)
    expect(form.fields[0]).toMatchObject({ type: 'rating', max: 5 })
    expect(form.doubleOptIn).toBe(true)
    const anonymous = fake('lf2', { key: 'anon', name: 'Anon', kind: 'survey', fields: fields.slice(0, 1), content: base.content, settings: base.settings })
    expect(toPublicLeadForm(project, anonymous).doubleOptIn).toBe(false)
    expect(makesLeads({ kind: 'survey', fields: [{ type: 'rating' }] })).toBe(false)
    expect(makesLeads({ kind: 'survey', fields: [{ type: 'email' }] })).toBe(true)
    expect(makesLeads({ kind: 'signup', fields: [] })).toBe(true)
  })

  test('after sending, the page asks to check the inbox only when an address came with the answers', () => {
    const form = serializeLeadForm(project, row)
    expect(afterSignupUrl(project, form, '', true)).toBe('/f/pk_1/poll?sent=1&pending=1')
    expect(afterSignupUrl(project, form, '', false)).toBe('/f/pk_1/poll?sent=1')
    expect(leadFormPage(project, row, { sent: true, pending: true })).toContain('Check your inbox')
    expect(leadFormPage(project, row, { sent: true })).toContain('Your answers were sent.</p>')
  })

  test('the embed draws a rating and sends it as a number', () => {
    const js = readFileSync(new URL('../public/forms.js', import.meta.url), 'utf8')
    expect(js).toContain("f.type === 'rating'")
    expect(js).toContain('values[f.key] = input.value ? Number(input.value) : \'\'')
  })
})

describe('a response and its lead', () => {
  type Row = { id: string, className: string, fields: Record<string, unknown>, get: (key: string) => unknown, set: (key: string, value: unknown) => void, unset: (key: string) => void, save: () => Promise<void> }
  const g = globalThis as Record<string, any>
  let rows: Row[] = []
  let saves = 0

  class Query {
    private equal: [string, unknown][] = []
    private after = ''
    private size = 1000
    constructor(private className: string) {}
    equalTo(field: string, value: unknown) { this.equal.push([field, value]); return this }
    greaterThan(_field: string, value: string) { this.after = value; return this }
    ascending() { return this }
    limit(n: number) { this.size = n; return this }
    private matches() { return rows.filter(row => row.className === this.className && this.equal.every(([field, value]) => row.get(field) === value)) }
    async first() { return this.matches()[0] }
    async count() { return this.matches().length }
    async find() { return this.matches().filter(row => row.id > this.after).sort((a, b) => a.id.localeCompare(b.id)).slice(0, this.size) }
  }
  class Response implements Row {
    id = ''
    className = 'LeadFormResponse'
    fields: Record<string, unknown> = {}
    set(key: string, value: unknown) { this.fields[key] = value }
    get(key: string) { return this.fields[key] }
    unset(key: string) { delete this.fields[key] }
    async save() { saves++; if (!this.id) { this.id = `r${rows.length + 1}`; rows.push(this) } }
  }

  const project = { id: 'p1' } as any
  const form = { id: 'lf1' } as any
  const contact = { id: 'c1', className: 'EndUser' } as any
  const store = (clientId: string, answers: Record<string, unknown> = { happiness: 8, email: 'ana@example.com' }) => storeLeadResponse(project, form, { answers: answers as any, locale: 'en', clientId }, 'Closed')

  beforeEach(() => {
    rows = []
    saves = 0
    g.useParse = () => ({ Query, Object: { extend: () => Response, saveAll: async (list: Row[]) => { for (const row of list) await row.save() } } })
    g.MASTER = { useMasterKey: true }
  })

  test('the response is linked to its contact once, and a retry hands back the same row', async () => {
    const first = await store('c-1')
    await linkLeadResponse(first, contact)
    const retry = await store('c-1')
    expect(retry).toBe(first)
    await linkLeadResponse(retry, { id: 'other' } as any)
    expect(rows).toHaveLength(1)
    expect(first.get('contact')).toBe(contact)
    expect(saves).toBe(2)
    expect(serializeLeadResponse(first as any)).toMatchObject({ answers: { happiness: 8, email: 'ana@example.com' }, contactId: 'c1' })
  })

  test('an answer without an address has no contact', async () => {
    const row = await store('', { happiness: 3 })
    expect('contactId' in serializeLeadResponse(row as any)).toBe(false)
  })

  test('erasing the contact keeps its answers, without the address or the link', async () => {
    const mine = await store('a')
    await linkLeadResponse(mine, contact)
    const someoneElse = await store('b', { happiness: 2, email: 'bo@example.com' })
    await linkLeadResponse(someoneElse, { id: 'c2' } as any)
    expect(await forgetLeadResponses(project, contact)).toBe(1)
    expect(mine.fields.answers).toEqual({ happiness: 8 })
    expect(mine.get('contact')).toBeUndefined()
    expect(someoneElse.fields.answers).toEqual({ happiness: 2, email: 'bo@example.com' })
  })
})
