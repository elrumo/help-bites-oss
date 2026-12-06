import { createError } from 'h3'
import { LEAD_FORM_LIMITS, leadFieldsOf, leadFormKindOf, leadResponsesCsv, tallyLeadResponses, type LeadAnswer, type LeadFormResponse, type LeadFormResults } from '#shared/leadForms'
import { eachBatch } from './batches'
import { iso, pointerId, type ParseObject } from './parse'

// A questionnaire's responses (lead forms of kind `survey`): one
// LeadFormResponse row per answered form, with the answers by field key and
// the language the person used. No contact, address or IP is kept. An app
// that retries sends the same `clientId`, and the retry keeps nothing new.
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
    createdAt: iso(row.createdAt)
  }
}

/**
 * Keeps one response. A `clientId` the form already has keeps nothing new, so
 * a retry lands once. A form at LEAD_FORM_LIMITS.responses answers 402 with
 * `closed` (the form's "closed" words), like a workspace at its contact limit.
 */
export async function storeLeadResponse(project: ParseObject, form: ParseObject, input: { answers: Record<string, LeadAnswer>, locale: string, clientId: string }, closed: string): Promise<void> {
  // ponytail: two requests racing with one clientId can both land; an app retries one at a time.
  if (input.clientId && await responsesOf(form).equalTo('clientId', input.clientId).first(MASTER)) return
  if (await responsesOf(form).count(MASTER) >= LEAD_FORM_LIMITS.responses) throw createError({ statusCode: 402, statusMessage: closed })
  const row = new (useParse().Object.extend('LeadFormResponse'))() as ParseObject
  row.set('project', project)
  row.set('form', form)
  row.set('answers', input.answers)
  row.set('locale', input.locale)
  if (input.clientId) row.set('clientId', input.clientId)
  await row.save(null, MASTER)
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

/** Every response added up, against the form's fields as they are now. */
export async function leadFormResults(form: ParseObject): Promise<LeadFormResults> {
  const fields = leadFieldsOf(form.get('fields'), leadFormKindOf(form.get('kind')))
  return tallyLeadResponses(fields, (await allResponses(form)).map(r => r.answers))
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
