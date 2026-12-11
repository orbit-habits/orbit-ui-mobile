import { fetchWithThrottle } from '@/lib/throttle-fetch'
import { useQuery, type QueryClient } from '@tanstack/react-query'

import { API } from '@orbit/shared/api'
import { ApiClientError, activeApiKeys, getFriendlyErrorMessage, prependCreatedApiKey } from '@orbit/shared/utils'
import type { ApiKey, ApiKeyCreateRequest, ApiKeyCreateResponse } from '@orbit/shared/types'
import { apiKeyKeys, profileKeys } from '@orbit/shared/query'
import { createApiKey, revokeApiKey } from '@/lib/actions/api-keys'
import { getHeldAccountId } from '@/stores/auth-store'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useAccountScopedState } from '@/hooks/use-session-reset'

import {
  clearApiKeyCreationGrant,
  consumeApiKeyCreationGrant,
  hasApiKeyCreationGrant,
} from '@/lib/step-up-storage'

import { useConfig } from '@/hooks/use-config'

async function fetchApiKeys(queryClient: QueryClient): Promise<ApiKey[]> {
  const cached = queryClient.getQueryData<ApiKey[]>(apiKeyKeys.lists())
  if (cached !== undefined && !hasApiKeyCreationGrant()) {
    return cached
  }
  const res = await fetchWithThrottle(API.apiKeys.list)
  if (!res.ok) {
    throw new ApiClientError(res.status, 'Failed to load API keys')
  }
  return res.json() as Promise<ApiKey[]>
}

interface UseApiKeyManagementParams {
  hasProAccess: boolean
  queryClient: QueryClient
  t: (key: string, params?: Record<string, string | number | Date>) => string
}

/** Owns the Orbit MCP API-key list plus its create and revoke mutations. */
export function useApiKeyManagement({
  hasProAccess,
  queryClient,
  t,
}: Readonly<UseApiKeyManagementParams>) {
  const [createKeyError, setCreateKeyError] = useAccountScopedState<string | null>(null)
  const [createGrantAvailable, setCreateGrantAvailable] = useAccountScopedState(hasApiKeyCreationGrant)
  const [revokingKeyId, setRevokingKeyId] = useAccountScopedState<string | null>(null)
  const [revokeKeyError, setRevokeKeyError] = useAccountScopedState<string | null>(null)
  const hasCachedKeys = queryClient.getQueryData<ApiKey[]>(apiKeyKeys.lists()) !== undefined

  const apiKeysQuery = useQuery({
    queryKey: apiKeyKeys.lists(),
    queryFn: () => fetchApiKeys(queryClient),
    enabled: hasProAccess && (createGrantAvailable || !hasCachedKeys),
    staleTime: 5 * 60 * 1000,
  })

  const apiKeys = activeApiKeys(apiKeysQuery.data ?? [])
  const { config } = useConfig()
  const canCreateKey = apiKeys.length < config.limits.maxActiveApiKeys


  const revokeKeyMutation = useAccountScopedMutation({
    mutationFn: (keyId: string, intendedAccountId) => revokeApiKey(keyId, intendedAccountId),
    onSuccess: (_data, keyId) => {
      setRevokingKeyId(null)
      setRevokeKeyError(null)
      queryClient.setQueryData<ApiKey[]>(apiKeyKeys.lists(), (old) =>
        old ? old.filter((key) => key.id !== keyId) : old,
      )
      void queryClient.invalidateQueries({ queryKey: apiKeyKeys.all })
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    },
    onError: (error) => {
      setRevokeKeyError(getFriendlyErrorMessage(error, t, 'orbitMcp.apiKeysError'))
    },
  })

  async function handleCreateKey(
    request: ApiKeyCreateRequest,
    onCreateGrantRequired: () => Promise<void>,
  ): Promise<ApiKeyCreateResponse | null> {
    const intendedAccountId = getHeldAccountId()
    const accountGeneration = getAccountGeneration()

    setCreateKeyError(null)
    if (!createGrantAvailable) {
      await onCreateGrantRequired()
      return null
    }
    try {
      const result = await createApiKey(request, intendedAccountId)
      if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) {
        setCreateKeyError(t('errors.api.accountChanged'))
        return null
      }

      if (!result.success) {
        clearApiKeyCreationGrant()
        setCreateGrantAvailable(false)
        await onCreateGrantRequired()
        return null
      }
      await queryClient.cancelQueries({ queryKey: apiKeyKeys.all })
      if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) {
        setCreateKeyError(t('errors.api.accountChanged'))
        return null
      }
      consumeApiKeyCreationGrant()
      setCreateGrantAvailable(false)
      const listed = queryClient.setQueryData<ApiKey[]>(apiKeyKeys.lists(), (previous) =>
        prependCreatedApiKey(previous, result.response),
      )
      if (listed === undefined) void queryClient.invalidateQueries({ queryKey: apiKeyKeys.lists() })
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
      return result.response
    } catch (error) {
      if (getAccountGeneration() !== accountGeneration) return null
      setCreateKeyError(getFriendlyErrorMessage(error, t, 'orbitMcp.createKeyError'))

      return null
    }
  }

  return {
    apiKeysQuery,
    apiKeys,
    canCreateKey,
    createGrantAvailable,
    createKeyError,
    clearCreateKeyError: () => setCreateKeyError(null),
    revokingKeyId,
    revokeKeyError,
    clearRevokeKeyError: () => setRevokeKeyError(null),
    setRevokingKeyId,
    revokeKeyMutation,
    handleCreateKey,
  }
}
