import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { apiKeyKeys, profileKeys } from '@orbit/shared/query'
import { createMockApiKey, createMockApiKeyCreateResponse } from '@orbit/shared/__tests__/factories'
import { useApiKeyManagement } from '@/hooks/use-api-key-management'
import { clearStepUpState, hasApiKeyCreationGrant, markStepUpVerified } from '@/lib/step-up-storage'

const mocks = vi.hoisted(() => ({ createApiKey: vi.fn(), keys: [] as unknown[], limit: 5 }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { limits: { maxActiveApiKeys: mocks.limit } } }) }))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showPersistentError: vi.fn() }) }))

vi.mock('@/lib/actions/api-keys', () => ({
  createApiKey: (...args: unknown[]) => mocks.createApiKey(...args),
  revokeApiKey: vi.fn(),
}))
import {
  holdAccount,
  recoverSameAccount,
  replaceAccountWith,
} from '@/__tests__/support/account-change'

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({ data: mocks.keys, isLoading: false, error: null, refetch: vi.fn() }),
  useQueryClient: () => queryClient,
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}))

let queryClient: QueryClient

function renderManagement() {
  return renderHook(() =>
    useApiKeyManagement({ hasProAccess: true, queryClient, t: (key: string) => key }),
  )
}

beforeEach(() => {
  mocks.keys = []
  mocks.limit = 5
  vi.stubGlobal('fetch', vi.fn())
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  clearStepUpState()
  holdAccount('user-1')
  markStepUpVerified('keys')
})

afterEach(() => {
  cleanup()
  clearStepUpState()
  queryClient.clear()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('disarms the API key creation grant when another account replaces the tab', async () => {
  const { result } = renderManagement()
  expect(result.current.createGrantAvailable).toBe(true)

  await replaceAccountWith('user-2')

  expect(result.current.createGrantAvailable).toBe(false)
})

it('keeps the grant when the same account recovers from a rejected refresh', async () => {
  const { result } = renderManagement()

  await recoverSameAccount('user-1')

  expect(result.current.createGrantAvailable).toBe(true)
})

it('does not return an old key or consume the next account grant', async () => {
  let releaseCreate!: (value: object) => void
  mocks.createApiKey.mockImplementationOnce(() => new Promise((resolve) => {
    releaseCreate = resolve
  }))
  const { result } = renderManagement()
  let creation!: Promise<unknown>
  act(() => { creation = result.current.handleCreateKey({ name: 'A key' }, async () => {}) })

  await replaceAccountWith('user-2')
  markStepUpVerified('keys')
  let returned: unknown
  await act(async () => {
    releaseCreate({ success: true, response: createMockApiKeyCreateResponse({ id: 'account-a-key', key: 'orbit_sk_account_a' }) })
    returned = await creation
  })

  expect(returned).toBeNull()
  expect(hasApiKeyCreationGrant()).toBe(true)
})

it('refreshes the profile count and updates the cached key list', async () => {
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  queryClient.setQueryData(apiKeyKeys.lists(), [createMockApiKey({ id: 'existing-key', name: 'Existing' })])
  mocks.createApiKey.mockResolvedValue({
    success: true,
    response: createMockApiKeyCreateResponse({ id: 'new-key', name: 'Scoped key', key: 'orbit_sk_new', keyPrefix: 'orb_scoped', scopes: ['read_habits'] }),
  })
  const { result } = renderManagement()
  await act(async () => { await result.current.handleCreateKey({ name: 'Scoped key', scopes: ['read_habits'] }, async () => {}) })
  expect(invalidate).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  expect(invalidate).not.toHaveBeenCalledWith({ queryKey: apiKeyKeys.all })
  const cached = queryClient.getQueryData<{ id: string; key?: string }[]>(apiKeyKeys.lists())
  expect(cached?.map((entry) => entry.id)).toEqual(['new-key', 'existing-key'])
  expect(cached?.[0]).not.toHaveProperty('key')
})

it('invalidates the key list when no list was cached to receive the new key', async () => {
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  mocks.createApiKey.mockResolvedValue({ success: true, response: createMockApiKeyCreateResponse({ id: 'new-key', key: 'orbit_sk_new' }) })
  const { result } = renderManagement()
  await act(async () => { await result.current.handleCreateKey({ name: 'A key' }, async () => {}) })
  expect(queryClient.getQueryData(apiKeyKeys.lists())).toBeUndefined()
  expect(invalidate).toHaveBeenCalledWith({ queryKey: apiKeyKeys.lists() })
})

it('reports the account change and keeps the grant and list when the account changes while the list queries cancel', async () => {
  const existing = createMockApiKey({ id: 'existing-key' })
  queryClient.setQueryData(apiKeyKeys.lists(), [existing])
  mocks.createApiKey.mockResolvedValue({ success: true, response: createMockApiKeyCreateResponse({ id: 'new-key', key: 'orbit_sk_new' }) })
  vi.spyOn(queryClient, 'cancelQueries').mockImplementationOnce(async () => {
    await replaceAccountWith('user-2')
    markStepUpVerified('keys')
  })
  const t = vi.fn((key: string) => key)
  const { result } = renderHook(() => useApiKeyManagement({ hasProAccess: true, queryClient, t }))
  let returned: unknown = 'unset'
  await act(async () => { returned = await result.current.handleCreateKey({ name: 'A key' }, async () => {}) })
  expect(returned).toBeNull()
  expect(t).toHaveBeenCalledWith('errors.api.accountChanged')
  expect(hasApiKeyCreationGrant()).toBe(true)
  expect(queryClient.getQueryData(apiKeyKeys.lists())).toEqual([existing])
})

it('uses the config cap to disable creation at three keys', () => {
  mocks.keys = ['one', 'two', 'three'].map((id) => createMockApiKey({ id }))
  mocks.limit = 3
  expect(renderManagement().result.current.canCreateKey).toBe(false)
  mocks.keys.pop()
  expect(renderManagement().result.current.canCreateKey).toBe(true)
})

it('leaves expired and revoked keys out of the list and the cap', () => {
  mocks.limit = 2
  mocks.keys = [
    createMockApiKey({ id: 'live' }),
    createMockApiKey({ id: 'expired', expiresAtUtc: '2020-01-01T00:00:00.000Z' }),
    createMockApiKey({ id: 'revoked', isRevoked: true }),
  ]
  const { result } = renderManagement()
  expect(result.current.apiKeys.map((key) => key.id)).toEqual(['live'])
  expect(result.current.canCreateKey).toBe(true)
})
