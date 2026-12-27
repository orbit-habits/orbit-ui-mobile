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
 * Puts a created key at the front of the cached key list. The one-time secret `key` never enters the cache.
 * A list that never loaded stays `undefined`, so the next fetch decides what it holds.
 */
export function prependCreatedApiKey(
  previous: readonly ApiKey[] | undefined,
  response: ApiKeyCreateResponse,
): ApiKey[] | undefined {
  if (previous === undefined) return undefined
  const { key: _secret, ...created } = response
  return [{ ...created, lastUsedAtUtc: null, isRevoked: false }, ...previous]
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

export function buildApiKeyCreateFlowBindings({
  creationMode,
  creating,
  createKeyError,
  isReadOnly,
  setIsReadOnly,
  expiresAt,
  timeZone,
  setExpiresAt,
  createdKey,
  setCreationMode,
  setCreatedKey,
  createKey,
  startStepUp,
  retainExpiryDraft,
}: {
  creationMode: 'simple' | 'scoped' | null
  creating: boolean
  createKeyError: string | null
  isReadOnly: boolean
  setIsReadOnly: (value: boolean) => void
  expiresAt: string
  timeZone: string | null | undefined
  setExpiresAt: (value: string) => void
  createdKey: ApiKeyCreateResponse | null
  setCreationMode: (mode: 'simple' | 'scoped' | null) => void
  setCreatedKey: (key: ApiKeyCreateResponse | null) => void
  createKey: (request: ApiKeyCreateRequest, onCreateGrantRequired?: () => Promise<void>) => Promise<ApiKeyCreateResponse | null>
  startStepUp: () => Promise<void>
  retainExpiryDraft: (expiresAt: string) => void
}) {
  return {
    scoped: creationMode === 'scoped',
    busy: creating,
    error: createKeyError,
    isReadOnly,
    onReadOnlyChange: setIsReadOnly,
    expiresAt,
    timeZone,
    onExpiryChange: setExpiresAt,
    createdKey,
    onCreate: (request: Omit<ApiKeyCreateRequest, 'isReadOnly'>, onCreateGrantRequired: () => Promise<void>) =>
      createKey({ ...request, isReadOnly }, onCreateGrantRequired),
    onCreateGrantRequired: () => {
      setCreationMode(null)
      void startStepUp()
    },
    onCreated: (result: ApiKeyCreateResponse) => {
      setCreationMode(null)
      setCreatedKey(result)
    },
    onClose: () => {
      setCreationMode(null)
      setCreatedKey(null)
      setExpiresAt(API_KEY_EXPIRY_DEFAULT)
      retainExpiryDraft(API_KEY_EXPIRY_DEFAULT)
    },
  }
}

export function confirmRevokeApiKey(
  management: {
    clearRevokeKeyError: () => void
    revokeKeyMutation: { mutate: (id: string) => void }
    setRevokingKeyId: (id: string | null) => void
  },
  id: string,
): void {
  management.clearRevokeKeyError()
  management.revokeKeyMutation.mutate(id)
  management.setRevokingKeyId(null)
}
