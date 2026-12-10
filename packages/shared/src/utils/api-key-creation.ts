import type { ApiKey, ApiKeyCreateRequest, ApiKeyCreateResponse } from '../types/api-key'
import { API_KEY_EXPIRY_DEFAULT } from '../validation/api-key-form'

export interface ApiKeyCreationAdapter {
  getAccountGeneration: () => number
  setCreating: (creating: boolean) => void
  createKey: (request: ApiKeyCreateRequest) => Promise<ApiKeyCreateResponse | null>
  retainExpiryDraft: (expiresAt: string) => void
}

export async function submitApiKeyCreation(
  request: ApiKeyCreateRequest,
  adapter: ApiKeyCreationAdapter,
): Promise<ApiKeyCreateResponse | null> {
  const creationAccount = adapter.getAccountGeneration()
  adapter.setCreating(true)
  try {
    const result = await adapter.createKey(request)
    if (adapter.getAccountGeneration() !== creationAccount) return null
    if (result) adapter.retainExpiryDraft(API_KEY_EXPIRY_DEFAULT)
    return result
  } finally {
    if (adapter.getAccountGeneration() === creationAccount) adapter.setCreating(false)
  }
}

export function openApiKeyScopeOrStartStepUp(
  createGrantAvailable: boolean,
  clearCreateKeyError: () => void,
  openScope: () => void,
  startStepUp: () => Promise<void>,
): void {
  clearCreateKeyError()
  if (!createGrantAvailable) {
    void startStepUp()
    return
  }
  openScope()
}

/**
 * Builds the listed `ApiKey` entry from a `201 Created` response without retaining the one-time raw `key`,
 * and puts it at the front of the cached list (`GetApiKeysQuery` orders newest first). A list that never loaded stays
 * `undefined`, so `setQueryData` leaves it alone and the caller invalidates it instead of caching a list of one key.
 */
export function prependCreatedApiKey(existing: readonly ApiKey[], created: ApiKeyCreateResponse): ApiKey[]
export function prependCreatedApiKey(existing: readonly ApiKey[] | undefined, created: ApiKeyCreateResponse): ApiKey[] | undefined
export function prependCreatedApiKey(
  existing: readonly ApiKey[] | undefined,
  created: ApiKeyCreateResponse,
): ApiKey[] | undefined {
  if (existing === undefined) return undefined
  const listed: ApiKey = {
    id: created.id,
    name: created.name,
    keyPrefix: created.keyPrefix,
    scopes: created.scopes,
    isReadOnly: created.isReadOnly,
    expiresAtUtc: created.expiresAtUtc,
    createdAtUtc: created.createdAtUtc,
    lastUsedAtUtc: null,
    isRevoked: false,
  }
  return [listed, ...existing.filter((key) => key.id !== listed.id)]
}

/**
 * The keys that the API counts against `maxActiveApiKeys`: not revoked and not expired. It matches
 * `ActiveApiKeyPredicate` in orbit-api. Each Claude.ai session gets an OAuth key that expires the same day,
 * so a count of every listed key reaches the limit after a few sessions and hides the create button.
 */
export function activeApiKeys(keys: readonly ApiKey[], now: Date = new Date()): ApiKey[] {
  const at = now.getTime()
  return keys.filter((key) => !key.isRevoked && (key.expiresAtUtc === null || Date.parse(key.expiresAtUtc) > at))
}
