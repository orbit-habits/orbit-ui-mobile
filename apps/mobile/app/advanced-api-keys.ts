import { useEffect, useState } from 'react'
import { useMutation, useQuery, type QueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import type { ApiKey, ApiKeyCreateRequest, ApiKeyCreateResponse } from '@orbit/shared/types'
import { apiKeyKeys, profileKeys } from '@orbit/shared/query'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { apiClient } from '@/lib/api-client'
import { getAccountGeneration } from '@/lib/session-epoch'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import {
  clearApiKeyCreationGrant,
  consumeApiKeyCreationGrant,
  hasApiKeyCreationGrant,
  rememberPendingApiKeyRevoke,
  takePendingApiKeyRevoke,
} from '@/lib/step-up-storage'
import { activeApiKeys, extractBackendErrorCode, extractBackendStatus, getFriendlyErrorMessage, prependCreatedApiKey } from '@orbit/shared/utils'

import { useConfig } from '@/hooks/use-config'

interface UseApiKeyManagementParams {
  hasProAccess: boolean
  isOnline: boolean
  queryClient: QueryClient
  onRevokeGrantRequired: () => Promise<void>
  t: (key: string, params?: Record<string, unknown>) => string
}

/** Owns the Orbit MCP API-key list plus its create and revoke mutations. */
export function useApiKeyManagement({
  hasProAccess,
  isOnline,
  queryClient,
  onRevokeGrantRequired,
  t,
}: Readonly<UseApiKeyManagementParams>) {
  const apiKeysQuery = useQuery({
    queryKey: apiKeyKeys.lists(),
    queryFn: async () => {
      const cached = queryClient.getQueryData<ApiKey[]>(apiKeyKeys.lists())
      if (cached !== undefined && !hasApiKeyCreationGrant()) return cached
      return apiClient<ApiKey[]>(API.apiKeys.list)
    },
    enabled: hasProAccess && (hasApiKeyCreationGrant() || queryClient.getQueryData(apiKeyKeys.lists()) === undefined),
    staleTime: 5 * 60 * 1000,
  })

  const apiKeys = activeApiKeys(apiKeysQuery.data ?? [])
  const { config } = useConfig()
  const canCreateKey = apiKeys.length < config.limits.maxActiveApiKeys
  const [createKeyError, setCreateKeyError] = useState<string | null>(null)
  const [createGrantAvailable, setCreateGrantAvailable] = useState(hasApiKeyCreationGrant)
  const [revokingKeyId, setRevokingKeyId] = useState<string | null>(null)
  const [revokeKeyError, setRevokeKeyError] = useAccountScopedState<string | null>(null)

  const revokeKeyMutation = useMutation({
    mutationFn: (id: string) =>
      performQueuedApiMutation({
        type: 'deleteApiKey',
        scope: 'apiKeys',
        endpoint: API.apiKeys.delete(id),
        method: 'DELETE',
        payload: undefined,
        targetEntityId: id,
        dedupeKey: `api-key-delete-${id}`,
      }),
    onMutate: async (id) => {
      const accountGeneration = getAccountGeneration()
      await queryClient.cancelQueries({ queryKey: apiKeyKeys.all })
      const previous = queryClient.getQueryData<ApiKey[]>(apiKeyKeys.lists())
      queryClient.setQueryData<ApiKey[]>(apiKeyKeys.lists(), (old) =>
        old ? old.filter((key) => key.id !== id) : old,
      )
      return { previous, accountGeneration }
    },
    onSuccess: () => setRevokeKeyError(null),
    onError: (error, id, context: { previous?: ApiKey[]; accountGeneration: number } | undefined) => {
      if (context && context.accountGeneration !== getAccountGeneration()) return
      if (context?.previous) {
        queryClient.setQueryData(apiKeyKeys.lists(), context.previous)
      }
      if (extractBackendStatus(error) === 428 && extractBackendErrorCode(error) === 'API_KEY_CREATION_CHALLENGE_REQUIRED') {
        clearApiKeyCreationGrant()
        setCreateGrantAvailable(false)
        rememberPendingApiKeyRevoke(id)
        void onRevokeGrantRequired()
        return
      }
      setRevokeKeyError(getFriendlyErrorMessage(error, t, 'orbitMcp.apiKeysError'))
    },
    onSettled: () => {
      setRevokingKeyId(null)
      if (isOnline) {
        void queryClient.invalidateQueries({ queryKey: apiKeyKeys.all })
        void queryClient.invalidateQueries({ queryKey: profileKeys.all })
      }
    },
  })

  useEffect(() => {
    const pendingKeyId = takePendingApiKeyRevoke()
    if (pendingKeyId !== null && hasApiKeyCreationGrant()) revokeKeyMutation.mutate(pendingKeyId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on return from the code step
  }, [])

  async function handleCreateKey(
    request: ApiKeyCreateRequest,
    onCreateGrantRequired: () => Promise<void>,
  ): Promise<ApiKeyCreateResponse | null> {
    const accountGeneration = getAccountGeneration()
    setCreateKeyError(null)
    if (!createGrantAvailable) {
      await onCreateGrantRequired()
      return null
    }
    if (!isOnline) {
      setCreateKeyError(t('errors.offline'))
      return null
    }
    try {
      const result = await apiClient<ApiKeyCreateResponse>(API.apiKeys.create, {
        method: 'POST',
        body: JSON.stringify(request),
      })
      if (getAccountGeneration() !== accountGeneration) return null
      await queryClient.cancelQueries({ queryKey: apiKeyKeys.all })
      if (getAccountGeneration() !== accountGeneration) {
        setCreateKeyError(t('errors.api.accountChanged'))
        return null
      }
      consumeApiKeyCreationGrant()
      setCreateGrantAvailable(false)
      const listed = queryClient.setQueryData<ApiKey[]>(apiKeyKeys.lists(), (previous) => prependCreatedApiKey(previous, result))
      if (listed === undefined) void queryClient.invalidateQueries({ queryKey: apiKeyKeys.lists() })
      await queryClient.invalidateQueries({ queryKey: profileKeys.all })
      return result
    } catch (caught: unknown) {
      if (getAccountGeneration() !== accountGeneration) return null
      if (
        extractBackendStatus(caught) === 428
        && extractBackendErrorCode(caught) === 'API_KEY_CREATION_CHALLENGE_REQUIRED'
      ) {
        clearApiKeyCreationGrant()
        setCreateGrantAvailable(false)
        await onCreateGrantRequired()
        return null
      }
      setCreateKeyError(t('orbitMcp.createKeyError'))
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
