defineRouteMeta({
  openAPI: {
    tags: ['Onboarding'], operationId: 'rearmOnboardingFlow', security: [{ AgentSession: [] }, { AdminApiKey: [] }],
    summary: 'Show an onboarding flow again',
    description: 'Starts the next `round` of the flow. Apps that keep what they showed by key and round (the what\'s-new broadcasts, docs/ONBOARDING.md#whats-new) show it once more to everyone it reaches, even people who saw it already. Takes effect at once for the published version; publishing again alone never re-shows a broadcast.',
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
    responses: { 200: { description: 'The flow, with its new `round`.' }, 404: { description: 'Not found.' } }
  }
})

export default defineEventHandler(async (event) => {
  const ctx = await requireMember(event, { can: 'content' })
  const { project, row } = await scopedOnboardingFlow(ctx, event)
  await rearmOnboardingFlow(row)
  return { flow: serializeOnboardingFlow(project, row) }
})
