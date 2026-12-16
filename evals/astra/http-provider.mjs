import { completeOfferAttempt } from './offer-lifecycle.mjs'
import { withLegacyProfileLanguage } from './fixtures/language.mjs'
import { suggestionAnswer } from './suggestions.mjs'
import { loadApiProvider } from 'promptfoo'
import { safeFailureMessage } from './credentials.mjs'
import { restoreOfferTimeZone } from './fixtures/offer-timezone.mjs'
import { gradedByOutcome } from './grade-method.mjs'
import { offerTurns, openCaseConversation, runOutcomeCase } from './client-path.mjs'

export default class AstraHttpProvider {
  constructor(options) {
    this.config = { ...options.config, validateStatus: '() => true' }
  }

  id() { return 'astra-http' }

  async refine(prompt, context, options) {
    const { config } = this
    const provider = await loadApiProvider('http', { options: { config: {
      ...config, url: `${config.url}/habit-suggestions/refine`,
      headers: { ...config.headers, 'Content-Type': 'application/json' },
      body: { draft: '{{refineDraftJson}}', instruction: '{{prompt}}', language: '{{clientContext.locale}}' },
      transformResponse: (draft, _text, { response }) => ({ refinedDraft: draft, httpStatus: response.status }),
    } } })
    const response = await provider.callApi(prompt, { ...context, vars: { ...context.vars,
      refineDraftJson: JSON.stringify(context.vars.refineDraft),
    } }, options)
    if (response.output?.httpStatus !== 200) return { ...response, output: { ...response.output, answer: '' } }
    const drafts = structuredClone(context.vars.baselineDrafts).map((draft) => draft.id === context.vars.refineDraft.id ? response.output.refinedDraft : draft)
    return { ...response, output: { ...response.output, drafts,
      answer: suggestionAnswer([{ type: 'block', kind: 'habitSuggestions', block: { drafts } }], context.vars.clientContext.locale),
    } }
  }

  async callApi(prompt, context, options) {
    try { return await withLegacyProfileLanguage(context.vars, () => this.attempt(prompt, context, options)) }
    finally { await restoreOfferTimeZone(context.vars) }
  }

  // A case with an outcome runs on the client path. An offers case then runs its lifecycle in the same conversation.
  async outcomeCase(vars) {
    if (vars.preconditionFailure) return runOutcomeCase(vars)
    const conversation = vars.conversation ?? openCaseConversation(vars)
    const response = await runOutcomeCase(vars, { conversation })
    if (vars.offerFamily && response.output?.composition && !response.error) {
      response.output.offerReadback = await completeOfferAttempt(response.output, vars, offerTurns(conversation))
    }
    return response
  }

  async attempt(prompt, context, options) {
    if (gradedByOutcome(context.vars)) return this.outcomeCase(context.vars)
    return this.refineCase(prompt, context, options)
  }

  async refineCase(prompt, context, options) {
    if (context.vars.preconditionFailure) return {
      error: `Precondition unavailable: ${context.vars.preconditionFailure}`,
      metadata: { astraPreconditionFailure: true, astraPreconditionReason: context.vars.preconditionFailure, rateLimitRetryable: false },
    }
    try {
      return await this.refine(prompt, context, options)
    } catch (error) {
      const status = error.name === 'HttpRateLimitError' && error.status === 429 ? 429 : null
      return { error: status ? 'Astra returned HTTP 429.' : `Astra HTTP request failed: ${safeFailureMessage(error)}`,
        metadata: { astraHttpStatus: status, rateLimitRetryable: false } }
    }
  }
}
