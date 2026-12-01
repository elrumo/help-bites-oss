import { createHash } from 'node:crypto'

defineRouteMeta({
  openAPI: {
    tags: ['Onboarding'], operationId: 'listPublicOnboardingFlows', security: [],
    summary: 'List published broadcasts for an app version',
    description: 'Public, no sign-in: `pk` is the project\'s public key. The published flows of one `kind` (default `whats-new`), newest published first, each shaped as `GET /v1/onboarding/{pk}/{key}` gives it, with its `audience` and `round`. With `appVersion` only the flows whose audience takes that version come back (an audience without rules takes every version); without it, every one. An app shows each flow it has not shown yet for its `round` (docs/ONBOARDING.md#whats-new). Open to any origin; cached for a minute and served stale for a week if HelpBites cannot be reached.',
    parameters: [
      { name: 'pk', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'kind', in: 'query', required: false, schema: { type: 'string', enum: ['whats-new', 'onboarding'] }, description: 'Which flows. Default `whats-new`.' },
      { name: 'appVersion', in: 'query', required: false, schema: { type: 'string' }, description: 'The app\'s version, such as `0.8.6` (a build suffix like ` (412)` is ignored).' },
      { name: 'locale', in: 'query', required: false, schema: { type: 'string' }, description: 'A language tag such as `es` or `pt-BR`.' },
      { name: 'visitor', in: 'query', required: false, schema: { type: 'string' }, description: 'An id your client keeps for the person (pricing A/B tests).' }
    ],
    responses: { 200: { description: '`{ flows }`, each as the single read gives it.' }, 304: { description: 'Not modified.' }, 400: { description: 'Unknown kind, or an appVersion that is not a version.' }, 404: { description: 'Unknown project.' }, 429: { description: 'Too many requests.' } }
  }
})

export default defineEventHandler(async (event) => {
  const body = { flows: await publicOnboardingFlows(event) }
  const etag = `"${createHash('sha1').update(JSON.stringify(body)).digest('hex')}"`
  if (handleCacheHeaders(event, { etag, maxAge: 60, cacheControls: ['stale-while-revalidate=86400', 'stale-if-error=604800'] })) return
  return body
})
