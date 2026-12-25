import type { ApiKeyCreateRequest } from '../types/api-key'
import { apiKeyFormSchema, getApiKeyNameError } from '../validation/api-key-form'

/** The steps of the API key create flow. `reveal` shows the new key once and is never a question. */
export type ApiKeyCreateStep = 'name' | 'access' | 'scope' | 'expiry' | 'reveal'
export type ApiKeyQuestionStep = Exclude<ApiKeyCreateStep, 'reveal'>

export const API_KEY_CREATE_QUESTION_KEYS: Readonly<Record<ApiKeyCreateStep, string>> = {
  name: 'orbitMcp.keyName',
  access: 'profile.apiKeys.accessQuestion',
  scope: 'profile.apiKeys.scopeLabel',
  expiry: 'profile.apiKeys.expiryQuestion',
  reveal: 'orbitMcp.revealHeading',
}

/** The place of the flow: the step on screen, the steps of this key, and the question before and after it. */
export interface ApiKeyCreatePosition {
  step: ApiKeyCreateStep
  steps: readonly ApiKeyCreateStep[]
  index: number
  next: ApiKeyQuestionStep | null
  previous: ApiKeyQuestionStep | null
}

/** Only a scoped key asks for its scope. A created key shows the reveal step, which has no way back. */
export function apiKeyCreatePosition(question: ApiKeyQuestionStep, scoped: boolean, created: boolean): ApiKeyCreatePosition {
  const steps: ApiKeyCreateStep[] = scoped ? ['name', 'access', 'scope', 'expiry', 'reveal'] : ['name', 'access', 'expiry', 'reveal']
  const step: ApiKeyCreateStep = created ? 'reveal' : question
  const index = steps.indexOf(step)
  const after = steps[index + 1]
  const before = steps[index - 1]
  return {
    step,
    steps,
    index,
    next: after && after !== 'reveal' ? after : null,
    previous: step !== 'reveal' && before ? (before as ApiKeyQuestionStep) : null,
  }
}

/** The scopes a scoped key offers, each with its plain name. The API checks each one against its own list. */
export const API_KEY_SCOPE_OPTIONS: readonly { scope: string; labelKey: string }[] = [
  { scope: 'read_habits', labelKey: 'profile.apiKeys.scopes.readHabits' },
  { scope: 'write_habits', labelKey: 'profile.apiKeys.scopes.writeHabits' },
  { scope: 'delete_habits', labelKey: 'profile.apiKeys.scopes.deleteHabits' },
  { scope: 'read_goals', labelKey: 'profile.apiKeys.scopes.readGoals' },
  { scope: 'write_goals', labelKey: 'profile.apiKeys.scopes.writeGoals' },
  { scope: 'delete_goals', labelKey: 'profile.apiKeys.scopes.deleteGoals' },
  { scope: 'read_tags', labelKey: 'profile.apiKeys.scopes.readTags' },
  { scope: 'write_tags', labelKey: 'profile.apiKeys.scopes.writeTags' },
  { scope: 'delete_tags', labelKey: 'profile.apiKeys.scopes.deleteTags' },
  { scope: 'read_profile_basic', labelKey: 'profile.apiKeys.scopes.readProfile' },
  { scope: 'read_notifications', labelKey: 'profile.apiKeys.scopes.readNotifications' },
  { scope: 'read_calendar', labelKey: 'profile.apiKeys.scopes.readCalendar' },
]

/** The picked scopes after one row changes, in the order of the list. */
export function toggleApiKeyScope(scopes: readonly string[], scope: string, checked: boolean): string[] {
  return API_KEY_SCOPE_OPTIONS.map((option) => option.scope).filter((option) => (option === scope ? checked : scopes.includes(option)))
}

/** The field a step sends the person back to, or null when its answer lets the flow go on. A scoped key needs one scope or more. */
export function apiKeyTextStepIssue(step: 'name' | 'scope', name: string, scopes: readonly string[]): 'name' | 'scope' | null {
  if (step === 'name') return getApiKeyNameError(name) ? 'name' : null
  return scopes.length > 0 ? null : 'scope'
}

export type ApiKeyCreateSubmission =
  | { kind: 'name' }
  | { kind: 'expiry' }
  | { kind: 'ready'; request: ApiKeyCreateRequest }

/** The answers as one create request, or the step that holds the wrong answer: a bad name goes back to the name step, a bad expiry stays on the expiry step. */
export function readApiKeyCreateSubmission({ name, scopes, expiresAt, scoped }: { name: string; scopes: readonly string[]; expiresAt: string; scoped: boolean }): ApiKeyCreateSubmission {
  const form = apiKeyFormSchema.safeParse({ name, expiresAt })
  if (!form.success) return { kind: getApiKeyNameError(name) ? 'name' : 'expiry' }
  return { kind: 'ready', request: { name: form.data.name, ...(scoped ? { scopes: [...scopes] } : {}), expiresAtUtc: form.data.expiresAt } }
}

/** The main action of a step. The access step has none: each option answers it. */
export function apiKeyCreatePrimary(step: ApiKeyCreateStep): { labelKey: string; action: 'continue' | 'create' | 'close' } | null {
  if (step === 'access') return null
  if (step === 'reveal') return { labelKey: 'orbitMcp.done', action: 'close' }
  if (step === 'expiry') return { labelKey: 'profile.apiKeys.scopeAction', action: 'create' }
  return { labelKey: 'common.continue', action: 'continue' }
}
