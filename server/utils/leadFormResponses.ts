import { createError } from 'h3'
import { LEAD_FORM_LIMITS, leadFieldsOf, leadFormKindOf, leadResponsesCsv, leadResultsOverview, tallyLeadResponses, type LeadAnswer, type LeadAnswerRow, type LeadFormField, type LeadFormResponse, type LeadFormResults } from '#shared/leadForms'
import { eachBatch } from './batches'
import { contactQuery } from './contacts'
import { iso, pointerId, type ParseObject } from './parse'

// A questionnaire's responses (lead forms of kind `survey`): one
// LeadFormResponse row per answered form, with the answers by field key and
// the language the person used. No IP is kept; an address only when the form
// has an email field and the person gave one, and then `contact` points at
// the lead it made (erasing that contact takes both out). An app that retries
// sends the same `clientId`, and the retry keeps nothing new.
// Operators read them back a page at a time, added up (tallyLeadResponses) or
// as CSV.

const responsesOf = (form: ParseObject) => new (useParse()).Query('LeadFormResponse').equalTo('form', form)

export function serializeLeadResponse(row: ParseObject): LeadFormResponse {
  const answers = row.get('answers')
  return {
    id: row.id || '',
    formId: pointerId(row.get('form')),
    answers: answers && typeof answers === 'object' && !Array.isArray(answers) ? answers as Record<string, LeadAnswer> : {},
    locale: String(row.get('locale') || ''),
    ...(row.get('contact') ? { contactId: pointerId(row.get('contact')) } : {}),
    createdAt: iso(row.createdAt)
  }
}

/**
 * Keeps one response and returns it. A `clientId` the form already has keeps
 * nothing new (the response it has comes back), so a retry lands once. A form
 * at LEAD_FORM_LIMITS.responses answers 402 with `closed` (the form's "closed"
 * words), like a workspace at its contact limit.
 */
export async function storeLeadResponse(project: ParseObject, form: ParseObject, input: { answers: Record<string, LeadAnswer>, locale: string, clientId: string }, closed: string): Promise<ParseObject> {
  // ponytail: two requests racing with one clientId can both land; an app retries one at a time.
  const kept = input.clientId ? await responsesOf(form).equalTo('clientId', input.clientId).first(MASTER) : undefined
  if (kept) return kept
  if (await responsesOf(form).count(MASTER) >= LEAD_FORM_LIMITS.responses) throw createError({ statusCode: 402, statusMessage: closed })
  const row = new (useParse().Object.extend('LeadFormResponse'))() as ParseObject
  row.set('project', project)
  row.set('form', form)
  row.set('answers', input.answers)
  row.set('locale', input.locale)
  if (input.clientId) row.set('clientId', input.clientId)
  await row.save(null, MASTER)
  return row
}

/** A response's lead: the contact its email made or found. A retry's response keeps the one it has. */
export async function linkLeadResponse(response: ParseObject, contact: ParseObject): Promise<void> {
  if (response.get('contact')) return
  response.set('contact', contact)
  await response.save(null, MASTER)
}

/**
 * Erasing a contact: the responses it answered stay, as anonymous ones (no
 * link, no email answer). Returns how many changed.
 */
export async function forgetLeadResponses(project: ParseObject, contact: ParseObject): Promise<number> {
  return await eachBatch(() => new (useParse()).Query('LeadFormResponse').equalTo('project', project).equalTo('contact', contact), async (rows) => {
    for (const row of rows) {
      const answers = { ...(row.get('answers') || {}) } as Record<string, unknown>
      delete answers.email
      row.set('answers', answers)
      row.unset('contact')
    }
    await useParse().Object.saveAll(rows, MASTER)
  }, { batchSize: 200 })
}

export async function countLeadResponses(form: ParseObject): Promise<number> {
  return await responsesOf(form).count(MASTER)
}

/** A page of a form's responses, newest first, and how many there are. */
export async function listLeadResponses(form: ParseObject, offset: number, limit: number): Promise<{ responses: LeadFormResponse[], total: number }> {
  const skip = Math.max(Math.floor(offset) || 0, 0)
  const take = Math.min(Math.max(Math.floor(limit) || 50, 1), 200)
  const [rows, total] = await Promise.all([responsesOf(form).descending('createdAt').skip(skip).limit(take).find(MASTER), countLeadResponses(form)])
  return { responses: rows.map(serializeLeadResponse), total }
}

async function allResponses(form: ParseObject): Promise<LeadFormResponse[]> {
  const out: LeadFormResponse[] = []
  await eachBatch(() => responsesOf(form), (rows) => { out.push(...rows.map(serializeLeadResponse)) }, { batchSize: 1000 })
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

/**
 * A sign-up form's answers, read back from its leads: the email, the name and each field's contact
 * attribute (a multiselect's "A, B" split again), in the contact's language, newest first.
 */
async function leadAnswers(project: ParseObject, form: ParseObject, fields: LeadFormField[]): Promise<LeadAnswerRow[]> {
  // ponytail: a contact that was already there keeps its own createdAt and attributes (forms only fill gaps), so its answers and date may predate this form.
  const out: LeadAnswerRow[] = []
  await eachBatch(() => contactQuery(project).equalTo('leadForms', form.id), (rows) => {
    for (const row of rows) {
      const attributes = (row.get('attributes') || {}) as Record<string, unknown>
      const answers: Record<string, unknown> = {}
      for (const f of fields) {
        const value = f.type === 'email' || f.type === 'name' ? row.get(f.type) : attributes[f.key]
        if (value === undefined || value === null || value === '') continue
        answers[f.key] = f.type === 'multiselect' && typeof value === 'string' ? value.split(', ') : value
      }
      out.push({ answers, locale: String(row.get('language') || ''), createdAt: iso(row.createdAt) })
    }
  }, { batchSize: 1000 })
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

/** Every answer of a form, newest first: a questionnaire's responses, a sign-up form's leads. */
export async function leadAnswerRows(project: ParseObject, form: ParseObject): Promise<{ fields: LeadFormField[], rows: LeadAnswerRow[] }> {
  const kind = leadFormKindOf(form.get('kind'))
  const fields = leadFieldsOf(form.get('fields'), kind)
  return { fields, rows: kind === 'survey' ? await allResponses(form) : await leadAnswers(project, form, fields) }
}

/** Every answer added up against the form's fields as they are now, with the overview on top. */
export async function leadFormResults(project: ParseObject, form: ParseObject): Promise<LeadFormResults> {
  const { fields, rows } = await leadAnswerRows(project, form)
  return { ...tallyLeadResponses(fields, rows.map(r => r.answers)), overview: leadResultsOverview(fields, rows) }
}

/** Every response as CSV, newest first. */
export async function leadFormResponsesCsv(form: ParseObject): Promise<string> {
  return leadResponsesCsv(leadFieldsOf(form.get('fields'), leadFormKindOf(form.get('kind'))), await allResponses(form))
}

export async function deleteLeadResponse(form: ParseObject, id: string): Promise<void> {
  const row = await responsesOf(form).equalTo('objectId', id).first(MASTER)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Response not found' })
  await row.destroy(MASTER)
}

/** Every response of a form, when the form goes. Returns how many went. */
export async function deleteLeadResponses(form: ParseObject): Promise<number> {
  return await eachBatch(() => responsesOf(form), rows => useParse().Object.destroyAll(rows, MASTER), { batchSize: 500 })
}
