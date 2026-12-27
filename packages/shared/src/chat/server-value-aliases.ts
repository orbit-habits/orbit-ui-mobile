import { z } from 'zod'

/**
 * The previous name of each AI value that the API still sends, or that an earlier build stored on a device.
 * The API serves both names until its contract stage, so the app reads each previous value as its current one,
 * and this module is the only place that names a previous value. https://martinfowler.com/bliki/ParallelChange.html
 */
export const CURRENT_VALUE_OF: Readonly<Record<string, string>> = {
  setProactiveAstra: 'setProactiveAi',
  SetProactiveAstra: 'SetProactiveAi',
  set_proactive_astra: 'set_proactive_ai',
  'profile.proactive-astra.write': 'profile.proactive-ai.write',
  'chat.toolResult.proactiveAstra.enabled': 'chat.toolResult.proactiveAi.enabled',
  'chat.toolResult.proactiveAstra.disabled': 'chat.toolResult.proactiveAi.disabled',
  astraAllowance: 'aiAllowance',
}

/** The API names each refused block answer with this prefix: `ASTRA_BLOCK_INVALID_SELECTION` and the rest. */
export const INVALID_BLOCK_ANSWER_PREFIXES = ['ASTRA_BLOCK_INVALID_', 'AI_BLOCK_INVALID_'] as const

export function currentServerValue(value: string): string {
  return Object.hasOwn(CURRENT_VALUE_OF, value) ? CURRENT_VALUE_OF[value]! : value
}

/** A string that the API sends, read under its current name. */
export const serverValueSchema = z.string().transform(currentServerValue)

export function isInvalidBlockAnswerCode(code: string): boolean {
  return INVALID_BLOCK_ANSWER_PREFIXES.some((prefix) => code.startsWith(prefix))
}

/**
 * The offline write that an earlier build queued for the proactive setting. A row keeps its stored type and endpoint,
 * and it replays to that endpoint, which the API serves until its contract stage.
 */
export const EARLIER_PROACTIVE_WRITE = {
  type: 'setProactiveAstra',
  endpoint: '/api/profile/proactive-astra',
  dedupeKey: 'profile-proactive-astra',
} as const

/** The links that earlier builds wrote. The app gives them no meaning, so each one opens where an unknown path, anchor or parameter opens. */
export const EARLIER_LINKS = {
  profilePage: '/profile/astra',
  profileAnchor: '#astra',
  conversationParameter: 'astra',
} as const

/** The user columns that an installed build reads until the API contract stage. The API writes only the new columns. */
export const EARLIER_USER_COLUMNS = {
  proactiveAiEnabled: 'ProactiveAstraEnabled',
  hasTriedAi: 'HasTriedAstra',
} as const
