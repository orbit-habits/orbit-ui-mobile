import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { apiKeyKeys, profileKeys } from '@orbit/shared/query'
import type {
  ApiKey,
  ApiKeyCreateRequest,
} from '@orbit/shared/types'

import { useApiKeyManagement } from '@/app/advanced-api-keys'
import { createMockApiKey, createMockApiKeyCreateResponse } from '@orbit/shared/__tests__/factories'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { consumeApiKeyCreationGrant } from '@/lib/step-up-storage'

const TestRenderer = require('react-test-renderer')

interface QueryResult {
  data?: unknown
  isLoading?: boolean
  error?: unknown
}

const mocks = vi.hoisted(() => {
  const store = new Map<string, unknown>()
  const queryClient = {
    cancelQueries: vi.fn(async () => {}),
    invalidateQueries: vi.fn(async () => {}),
    getQueryData: vi.fn((key: readonly unknown[]) => store.get(JSON.stringify(key))),
    setQueryData: vi.fn((key: readonly unknown[], updater: unknown) => {
      const serialized = JSON.stringify(key)
      const next =
        typeof updater === 'function'
          ? (updater as (old: unknown) => unknown)(store.get(serialized))
          : updater
      store.set(serialized, next)
      return next
    }),
  }
  const queryConfigs: { queryKey: readonly unknown[]; queryFn: () => unknown }[] = []
  const apiKeysResult: QueryResult = { data: [] }
  return {
    limit: 5,
    store,
    queryClient,
    queryConfigs,
    apiKeysResult,
    apiClient: vi.fn(),
    performQueuedApiMutation: vi.fn(() => Promise.resolve(undefined)),
  }
})

vi.mock('@tanstack/react-query', () => ({
  useQuery: vi.fn((config: { queryKey: readonly unknown[]; queryFn: () => unknown }) => {
    mocks.queryConfigs.push(config)
    if (config.queryKey.includes('apiKeys')) return mocks.apiKeysResult
    return { data: undefined }
  }),
  useMutation: vi.fn((config: unknown) => config),
}))

vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { limits: { maxActiveApiKeys: mocks.limit } } }) }))

vi.mock('@/lib/api-client', () => ({
  apiClient: mocks.apiClient,
}))

vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: mocks.performQueuedApiMutation,
}))

vi.mock('@/lib/step-up-storage', () => ({
  hasApiKeyCreationGrant: () => true,
  consumeApiKeyCreationGrant: vi.fn(),
  clearApiKeyCreationGrant: vi.fn(),
}))

type ApiKeyManagement = ReturnType<typeof useApiKeyManagement>

function apiKey(id: string): ApiKey {
  return createMockApiKey({ id })
}

function translate(key: string): string {
  return key
}

function renderApiKeys(
  options: { hasProAccess?: boolean; isOnline?: boolean } = {},
): { current: ApiKeyManagement } {
  const ref: { current: ApiKeyManagement | null } = { current: null }
  function Harness() {
    ref.current = useApiKeyManagement({
      hasProAccess: options.hasProAccess ?? true,
      isOnline: options.isOnline ?? true,
      queryClient: mocks.queryClient as never,
      t: translate,
    })
    return null
  }
  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(Harness))
  })
  if (!ref.current) throw new Error('useApiKeyManagement did not render')
  return ref as { current: ApiKeyManagement }
}

function currentKeys(): ApiKey[] {
  return (mocks.store.get(JSON.stringify(apiKeyKeys.lists())) as ApiKey[] | undefined) ?? []
}

interface CapturedMutation {
  mutationFn: (variables: unknown) => Promise<unknown>
  onMutate?: (variables: unknown) => unknown
  onError?: (error: unknown, variables: unknown, context: unknown) => void
  onSettled?: (
    data: unknown,
    error: unknown,
    variables: unknown,
    context: unknown,
  ) => void
}

function asMutation(mutation: unknown): CapturedMutation {
  return mutation as CapturedMutation
}

describe('useApiKeyManagement', () => {
  beforeEach(() => {
    mocks.limit = 5
    mocks.store.clear()
    mocks.queryConfigs = []
    mocks.apiKeysResult = { data: [] }
    mocks.queryClient.cancelQueries.mockClear()
    mocks.queryClient.invalidateQueries.mockClear()
    mocks.queryClient.getQueryData.mockClear()
    mocks.queryClient.setQueryData.mockClear()
    mocks.apiClient.mockReset()
    mocks.performQueuedApiMutation.mockClear()
  })

  it('fetches only the API keys needed by the relocated surface', async () => {
    mocks.apiClient.mockResolvedValue([])
    renderApiKeys()

    const listConfig = mocks.queryConfigs.find(
      (config) => config.queryKey.includes('apiKeys') && config.queryKey.includes('list'),
    )
    await listConfig?.queryFn()

    expect(mocks.apiClient).toHaveBeenCalledWith(API.apiKeys.list)
    expect(mocks.queryConfigs).toHaveLength(1)
  })

  it('wires the revoke mutation to the queued delete endpoint', async () => {
    const hook = renderApiKeys()

    await asMutation(hook.current.revokeKeyMutation).mutationFn('k-1')

    expect(mocks.performQueuedApiMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'deleteApiKey',
        endpoint: API.apiKeys.delete('k-1'),
        method: 'DELETE',
        dedupeKey: 'api-key-delete-k-1',
      }),
    )
  })

  it('caps key creation at the maximum of five keys', () => {
    mocks.apiKeysResult = {
      data: Array.from({ length: 5 }, (_unused, index) => apiKey(String(index))),
    }
    expect(renderApiKeys().current.canCreateKey).toBe(false)

    mocks.apiKeysResult = {
      data: Array.from({ length: 4 }, (_unused, index) => apiKey(String(index))),
    }
    expect(renderApiKeys().current.canCreateKey).toBe(true)
  })

  it('leaves expired and revoked keys out of the list and the cap', () => {
    mocks.apiKeysResult = {
      data: [
        createMockApiKey({ id: 'live' }),
        ...Array.from({ length: 5 }, (_unused, index) =>
          createMockApiKey({ id: `expired-${index}`, expiresAtUtc: '2020-01-01T00:00:00.000Z' }),
        ),
        createMockApiKey({ id: 'revoked', isRevoked: true }),
      ],
    }
    const management = renderApiKeys().current
    expect(management.apiKeys.map((key) => key.id)).toEqual(['live'])
    expect(management.canCreateKey).toBe(true)
  })

  it('short-circuits create when offline and never calls the API', async () => {
    const hook = renderApiKeys({ isOnline: false })

    let result: unknown
    const request: ApiKeyCreateRequest = { name: 'CI key' }
    await TestRenderer.act(async () => {
      result = await hook.current.handleCreateKey(request, () => Promise.resolve())
    })

    expect(result).toBeNull()
    expect(hook.current.createKeyError).toBe('errors.offline')
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('creates a key online, prepends the key to the cache, and returns the response', async () => {
    mocks.store.set(JSON.stringify(apiKeyKeys.lists()), [apiKey('existing')])
    const created = createMockApiKeyCreateResponse({ id: 'k-1', name: 'CI key', key: 'sk-live', keyPrefix: 'orb_ci', scopes: ['read_habits'] })
    mocks.apiClient.mockResolvedValue(created)
    const hook = renderApiKeys({ isOnline: true })

    const request: ApiKeyCreateRequest = { name: 'CI key', scopes: ['goals.read'] }
    let result: unknown
    await TestRenderer.act(async () => {
      result = await hook.current.handleCreateKey(request, () => Promise.resolve())
    })

    expect(result).toBe(created)
    expect(mocks.apiClient).toHaveBeenCalledWith(API.apiKeys.create, {
      method: 'POST',
      body: JSON.stringify(request),
    })
    expect(mocks.queryClient.invalidateQueries).not.toHaveBeenCalledWith({
      queryKey: apiKeyKeys.all,
    })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: profileKeys.all,
    })
    expect(currentKeys().map((entry) => entry.id)).toEqual(['k-1', 'existing'])
    expect('key' in currentKeys()[0]!).toBe(false)
    expect(hook.current.createKeyError).toBeNull()
  })

  it('invalidates the key list when no list was cached to receive the new key', async () => {
    mocks.apiClient.mockResolvedValue(createMockApiKeyCreateResponse({ id: 'k-1', key: 'sk-live' }))
    const hook = renderApiKeys({ isOnline: true })

    await TestRenderer.act(async () => {
      await hook.current.handleCreateKey({ name: 'CI key' }, () => Promise.resolve())
    })

    expect(mocks.store.get(JSON.stringify(apiKeyKeys.lists()))).toBeUndefined()
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: apiKeyKeys.lists() })
  })

  it('returns null, keeps the grant and leaves the list as it was when the account changes while the list queries cancel', async () => {
    mocks.store.set(JSON.stringify(apiKeyKeys.lists()), [apiKey('existing')])
    mocks.apiClient.mockResolvedValue(createMockApiKeyCreateResponse({ id: 'k-1', key: 'sk-live' }))
    mocks.queryClient.cancelQueries.mockImplementationOnce(() => { advanceAccountGeneration(); return Promise.resolve() })
    vi.mocked(consumeApiKeyCreationGrant).mockClear()
    const hook = renderApiKeys({ isOnline: true })

    let result: unknown = 'unset'
    await TestRenderer.act(async () => {
      result = await hook.current.handleCreateKey({ name: 'CI key' }, () => Promise.resolve())
    })

    expect(result).toBeNull()
    expect(consumeApiKeyCreationGrant).not.toHaveBeenCalled()
    expect(currentKeys().map((entry) => entry.id)).toEqual(['existing'])
  })

  it('surfaces a create error when the API call throws', async () => {
    mocks.apiClient.mockRejectedValue(new Error('boom'))
    const hook = renderApiKeys({ isOnline: true })

    let result: unknown
    await TestRenderer.act(async () => {
      result = await hook.current.handleCreateKey(
        { name: 'CI key' },
        () => Promise.resolve(),
      )
    })

    expect(result).toBeNull()
    expect(hook.current.createKeyError).toBe('orbitMcp.createKeyError')
  })

  it('optimistically revokes a key and rolls back on error', async () => {
    mocks.store.set(JSON.stringify(apiKeyKeys.lists()), [apiKey('a'), apiKey('b')])
    const hook = renderApiKeys()

    const revokeKeyMutation = asMutation(hook.current.revokeKeyMutation)
    let context: unknown
    await TestRenderer.act(async () => {
      context = await revokeKeyMutation.onMutate?.('a')
    })
    expect(currentKeys().map((key) => key.id)).toEqual(['b'])

    TestRenderer.act(() => {
      revokeKeyMutation.onError?.(new Error('boom'), 'a', context)
    })
    expect(currentKeys().map((key) => key.id)).toEqual(['a', 'b'])
  })

  it('clears the revoking id and invalidates on settle when online', () => {
    const hook = renderApiKeys({ isOnline: true })

    TestRenderer.act(() => {
      hook.current.setRevokingKeyId('a')
    })
    expect(hook.current.revokingKeyId).toBe('a')

    TestRenderer.act(() => {
      asMutation(hook.current.revokeKeyMutation).onSettled?.(undefined, null, 'a', undefined)
    })

    expect(hook.current.revokingKeyId).toBeNull()
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: apiKeyKeys.all,
    })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: profileKeys.all,
    })
  })
})

it('uses the configured cap to disable creation at three keys', () => {
  mocks.limit = 3
  mocks.apiKeysResult = { data: [apiKey('one'), apiKey('two'), apiKey('three')] }
  expect(renderApiKeys().current.canCreateKey).toBe(false)
  mocks.apiKeysResult = { data: [apiKey('one'), apiKey('two')] }
  expect(renderApiKeys().current.canCreateKey).toBe(true)
})
