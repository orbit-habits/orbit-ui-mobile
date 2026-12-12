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
import { clearStepUpState, hasApiKeyCreationGrant, markStepUpVerified } from '@/lib/step-up-storage'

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
    fetch: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
  }
})

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQuery: vi.fn((config: { queryKey: readonly unknown[]; queryFn: () => unknown }) => {
    mocks.queryConfigs.push(config)
    if (config.queryKey.includes('apiKeys')) return mocks.apiKeysResult
    return { data: undefined }
  }),
  useMutation: vi.fn((config: unknown) => config),
}))

vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { limits: { maxActiveApiKeys: mocks.limit } } }) }))

function sentRequests(): { method: string; path: string; body: unknown }[] {
  return mocks.fetch.mock.calls.map(([url, init]) => ({
    method: init?.method ?? 'GET',
    path: new URL(url).pathname,
    body: init?.body,
  }))
}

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
    clearStepUpState()
    markStepUpVerified('keys')
    mocks.limit = 5
    mocks.store.clear()
    mocks.queryConfigs = []
    mocks.apiKeysResult = { data: [] }
    mocks.queryClient.cancelQueries.mockClear()
    mocks.queryClient.invalidateQueries.mockClear()
    mocks.queryClient.getQueryData.mockClear()
    mocks.queryClient.setQueryData.mockClear()
    mocks.fetch.mockReset()
    vi.stubGlobal('fetch', mocks.fetch)
  })

  it('fetches only the API keys needed by the relocated surface', async () => {
    mocks.fetch.mockImplementation(() => Promise.resolve(Response.json([])))
    renderApiKeys()

    const listConfig = mocks.queryConfigs.find(
      (config) => config.queryKey.includes('apiKeys') && config.queryKey.includes('list'),
    )
    await listConfig?.queryFn()

    expect(sentRequests()).toEqual([{ method: 'GET', path: API.apiKeys.list, body: undefined }])
    expect(mocks.queryConfigs).toHaveLength(1)
  })

  it('wires the revoke mutation to the queued delete endpoint', async () => {
    mocks.fetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
    const hook = renderApiKeys()

    await asMutation(hook.current.revokeKeyMutation).mutationFn('k-1')

    expect(sentRequests()).toEqual([{ method: 'DELETE', path: API.apiKeys.delete('k-1'), body: undefined }])
  })

  it('queues the revoke when the network drops', async () => {
    mocks.fetch.mockRejectedValue(new TypeError('Network request failed'))
    const hook = renderApiKeys()

    const result = await asMutation(hook.current.revokeKeyMutation).mutationFn('k-1')

    expect(result).toMatchObject({ queued: true })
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
    expect(sentRequests()).toEqual([])
  })

  it('creates a key online, prepends the key to the cache, and returns the response', async () => {
    mocks.store.set(JSON.stringify(apiKeyKeys.lists()), [apiKey('existing')])
    const created = createMockApiKeyCreateResponse({ id: 'k-1', name: 'CI key', key: 'sk-live', keyPrefix: 'orb_ci', scopes: ['read_habits'] })
    mocks.fetch.mockImplementation(() => Promise.resolve(Response.json(created)))
    const hook = renderApiKeys({ isOnline: true })

    const request: ApiKeyCreateRequest = { name: 'CI key', scopes: ['goals.read'] }
    let result: unknown
    await TestRenderer.act(async () => {
      result = await hook.current.handleCreateKey(request, () => Promise.resolve())
    })

    expect(result).toEqual(created)
    expect(sentRequests()).toEqual([{ method: 'POST', path: API.apiKeys.create, body: JSON.stringify(request) }])
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: profileKeys.all,
    })
    expect(currentKeys().map((entry) => entry.id)).toEqual(['k-1', 'existing'])
    expect('key' in currentKeys()[0]!).toBe(false)
    expect(hook.current.createKeyError).toBeNull()
  })

  it('returns null, keeps the grant and leaves the list as it was when the account changes while the list queries cancel', async () => {
    mocks.store.set(JSON.stringify(apiKeyKeys.lists()), [apiKey('existing')])
    mocks.fetch.mockImplementation(() => Promise.resolve(Response.json(createMockApiKeyCreateResponse({ id: 'k-1', key: 'sk-live' }))))
    mocks.queryClient.cancelQueries.mockImplementationOnce(() => { advanceAccountGeneration(); markStepUpVerified('keys'); return Promise.resolve() })
    const hook = renderApiKeys({ isOnline: true })

    let result: unknown = 'unset'
    await TestRenderer.act(async () => {
      result = await hook.current.handleCreateKey({ name: 'CI key' }, () => Promise.resolve())
    })

    expect(result).toBeNull()
    expect(hasApiKeyCreationGrant()).toBe(true)
    expect(hook.current.createKeyError).toBe('errors.api.accountChanged')
    expect(currentKeys().map((entry) => entry.id)).toEqual(['existing'])
  })

  it('surfaces a create error when the API call throws', async () => {
    mocks.fetch.mockRejectedValue(new Error('boom'))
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

  it('writes no key and no error when a revoke fails after the account changes', async () => {
    mocks.store.set(JSON.stringify(apiKeyKeys.lists()), [apiKey('a'), apiKey('b')])
    const hook = renderApiKeys()

    let context: unknown
    await TestRenderer.act(async () => {
      context = await asMutation(hook.current.revokeKeyMutation).onMutate?.('a')
    })
    TestRenderer.act(() => { advanceAccountGeneration() })
    mocks.store.clear()
    TestRenderer.act(() => {
      asMutation(hook.current.revokeKeyMutation).onError?.(new Error('boom'), 'a', context)
    })

    expect(currentKeys()).toEqual([])
    expect(hook.current.revokeKeyError).toBeNull()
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
