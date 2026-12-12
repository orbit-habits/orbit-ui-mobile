import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { apiKeyKeys } from '@orbit/shared/query'
import { createApiClientError } from '@orbit/shared/utils'
import { createMockApiKey } from '@orbit/shared/__tests__/factories'
import { useApiKeyManagement } from '@/hooks/use-api-key-management'
import { clearStepUpState, hasApiKeyCreationGrant, markStepUpVerified } from '@/lib/step-up-storage'
import { holdAccount, resetAuthStore } from '@/__tests__/support/account-change'

const mocks = vi.hoisted(() => ({ revokeApiKey: vi.fn() }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { limits: { maxActiveApiKeys: 5 } } }) }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showPersistentError: vi.fn() }) }))
vi.mock('@/lib/actions/api-keys', () => ({
  createApiKey: vi.fn(),
  revokeApiKey: (...args: unknown[]) => mocks.revokeApiKey(...args),
}))

const keep = createMockApiKey({ id: 'key-keep' })
const doomed = createMockApiKey({ id: 'key-doomed' })
let queryClient: QueryClient

function challengeRequired() {
  return createApiClientError(428, { errorCode: 'API_KEY_CREATION_CHALLENGE_REQUIRED' }, 'Challenge required')
}

function renderManagement(onRevokeGrantRequired: () => Promise<void>) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return renderHook(
    () => useApiKeyManagement({ hasProAccess: true, queryClient, onRevokeGrantRequired, t: (key: string) => key }),
    { wrapper },
  )
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(apiKeyKeys.lists(), [keep, doomed])
  vi.stubGlobal('fetch', vi.fn())
  clearStepUpState()
  holdAccount('user-1')
  markStepUpVerified('keys')
})

afterEach(async () => {
  cleanup()
  clearStepUpState()
  queryClient.clear()
  await resetAuthStore()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('opens the e-mail code step when a revoke answers the challenge error, with no dead-end error', async () => {
  mocks.revokeApiKey.mockRejectedValueOnce(challengeRequired())
  const openCodeStep = vi.fn(() => Promise.resolve())
  const { result } = renderManagement(openCodeStep)

  await act(async () => { result.current.revokeKeyMutation.mutate(doomed.id) })

  await waitFor(() => expect(openCodeStep).toHaveBeenCalledTimes(1))
  expect(result.current.revokeKeyError).toBeNull()
  expect(hasApiKeyCreationGrant()).toBe(false)
  expect(queryClient.getQueryData<{ id: string }[]>(apiKeyKeys.lists())?.map((key) => key.id)).toEqual(['key-keep', 'key-doomed'])
})

it('revokes the same key after the correct code and drops it from the list', async () => {
  mocks.revokeApiKey.mockRejectedValueOnce(challengeRequired())
  const first = renderManagement(() => Promise.resolve())
  await act(async () => { first.result.current.revokeKeyMutation.mutate(doomed.id) })
  await waitFor(() => expect(mocks.revokeApiKey).toHaveBeenCalledTimes(1))
  first.unmount()

  markStepUpVerified('keys')
  mocks.revokeApiKey.mockResolvedValueOnce(undefined)
  const second = renderManagement(() => Promise.resolve())

  await waitFor(() => expect(mocks.revokeApiKey).toHaveBeenCalledTimes(2))
  expect(mocks.revokeApiKey).toHaveBeenLastCalledWith(doomed.id, expect.anything())
  await waitFor(() =>
    expect(queryClient.getQueryData<{ id: string }[]>(apiKeyKeys.lists())?.map((key) => key.id)).toEqual(['key-keep']),
  )
  expect(second.result.current.revokeKeyError).toBeNull()
})

it('drops the pending revoke when the person leaves the code step without a grant', async () => {
  mocks.revokeApiKey.mockRejectedValueOnce(challengeRequired())
  const first = renderManagement(() => Promise.resolve())
  await act(async () => { first.result.current.revokeKeyMutation.mutate(doomed.id) })
  await waitFor(() => expect(mocks.revokeApiKey).toHaveBeenCalledTimes(1))
  first.unmount()

  renderManagement(() => Promise.resolve())
  markStepUpVerified('keys')
  renderManagement(() => Promise.resolve())

  expect(mocks.revokeApiKey).toHaveBeenCalledTimes(1)
})

it('still shows a plain error for a revoke that fails for another reason', async () => {
  mocks.revokeApiKey.mockRejectedValueOnce(createApiClientError(500, { error: 'Server' }, 'Server'))
  const openCodeStep = vi.fn(() => Promise.resolve())
  const { result } = renderManagement(openCodeStep)

  await act(async () => { result.current.revokeKeyMutation.mutate(doomed.id) })

  await waitFor(() => expect(result.current.revokeKeyError).not.toBeNull())
  expect(openCodeStep).not.toHaveBeenCalled()
})
