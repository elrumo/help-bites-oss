import { createError } from 'h3'
import { LEAD_REVIEW_LIMITS, LEAD_REVIEW_SYSTEM, leadFormKindOf, leadResultsOverview, leadReviewPrompt, tallyLeadResponses, type LeadFormReview } from '#shared/leadForms'
import { DEFAULT_CONTENT_LOCALE, localeName, normalizeLocale } from '#shared/locales'
import { chatCompletion, resolveAi, workspaceOfRow } from './aiGateway'
import { eachBatch } from './batches'
import { leadAnswerRows } from './leadFormResponses'
import { iso, pointerId, type ParseObject } from './parse'
import { LIMITS, rateLimit } from './rateLimit'

// "Review with AI" on a form's results: the AI reads the totals and the newest answers (never an
// email, a name or a phone number) and writes what stands out. Each review is kept as a
// LeadFormReview row, dated, so earlier ones stay readable; a form keeps its newest
// LEAD_REVIEW_LIMITS.kept and they go with the form.

const reviewsOf = (form: ParseObject) => new (useParse()).Query('LeadFormReview').equalTo('form', form)

function serializeLeadReview(row: ParseObject): LeadFormReview {
  return { id: row.id || '', formId: pointerId(row.get('form')), text: String(row.get('text') || ''), count: Number(row.get('count') || 0), locale: String(row.get('locale') || ''), createdAt: iso(row.createdAt) }
}

/** A form's saved reviews, newest first. */
export async function listLeadReviews(form: ParseObject): Promise<LeadFormReview[]> {
  return (await reviewsOf(form).descending('createdAt').limit(LEAD_REVIEW_LIMITS.kept).find(MASTER)).map(serializeLeadReview)
}

/** Asks the AI for a new review of every answer so far, in `locale` (the operator's), and keeps it. */
export async function reviewLeadForm(ctx: MemberContext, project: ParseObject, form: ParseObject, locale: unknown): Promise<LeadFormReview> {
  const route = await resolveAi(await workspaceOfRow(project))
  if (!route) throw createError({ statusCode: 501, statusMessage: 'AI is not set up for this workspace.' })
  await rateLimit(`sb:rl:formreview:${ctx.agentId}`, LIMITS.formReviewsPerAgent.limit, LIMITS.formReviewsPerAgent.window)
  const { fields, rows } = await leadAnswerRows(project, form)
  if (!rows.length) throw createError({ statusCode: 400, statusMessage: 'Nothing to review yet: the form has no answers.' })
  const language = normalizeLocale(locale) || DEFAULT_CONTENT_LOCALE
  const results = { ...tallyLeadResponses(fields, rows.map(r => r.answers)), overview: leadResultsOverview(fields, rows) }
  const prompt = leadReviewPrompt({ name: String(form.get('name') || ''), kind: leadFormKindOf(form.get('kind')), fields }, results, rows, localeName(language, 'en'))
  const { text } = await chatCompletion(route, { messages: [{ role: 'system', content: LEAD_REVIEW_SYSTEM }, { role: 'user', content: prompt }], temperature: 0.3, max_tokens: 2000 }, { timeoutMs: 120_000 })
  const row = new (useParse().Object.extend('LeadFormReview'))() as ParseObject
  row.set({ project, form, text, count: rows.length, locale: language })
  const saved = serializeLeadReview(await row.save(null, MASTER))
  const old = await reviewsOf(form).descending('createdAt').skip(LEAD_REVIEW_LIMITS.kept).limit(100).find(MASTER)
  if (old.length) await useParse().Object.destroyAll(old, MASTER)
  return saved
}

export async function deleteLeadReview(form: ParseObject, id: string): Promise<void> {
  const row = await reviewsOf(form).equalTo('objectId', id).first(MASTER)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Review not found' })
  await row.destroy(MASTER)
}

/** Every review of a form, when the form goes. */
export async function deleteLeadReviews(form: ParseObject): Promise<number> {
  return await eachBatch(() => reviewsOf(form), rows => useParse().Object.destroyAll(rows, MASTER), { batchSize: 500 })
}
