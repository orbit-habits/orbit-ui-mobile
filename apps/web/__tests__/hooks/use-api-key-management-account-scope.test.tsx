import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { reconcileAgentQueries } from '@orbit/shared/hooks'
import { apiKeyKeys, profileKeys } from '@orbit/shared/query'
import { createMockApiKey, createMockProfile } from '@orbit/shared/__tests__/factories'
import { chooseApiKeyCreation } from '@/__tests__/support/api-key-creation'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { useApiKeyManagement } from '@/hooks/use-api-key-management'
import { bindStepUpStateToAccount, clearStepUpState, hasApiKeyCreationGrant, markStepUpVerified } from '@/lib/step-up-storage'

const mocks = vi.hoisted(() => ({ createApiKey: vi.fn(), keys: [] as unknown[], limit: 5, realQuery: false }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { limits: { maxActiveApiKeys: mocks.limit } } }) }))

vi.mock('next-intl', () => ({ useLocale: () => 'pt-BR', useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showPersistentError: vi.fn() }) }))

vi.mock('@/lib/actions/api-keys', () => ({
  createApiKey: (...args: unknown[]) => mocks.createApiKey(...args),
  requestApiKeyCreationChallenge: vi.fn(),
  revokeApiKey: vi.fn(),
}))
import {
  holdAccount,
  recoverSameAccount,
  replaceAccountWith,
} from '@/__tests__/support/account-change'

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQuery: (options: Parameters<typeof actual.useQuery>[0]) =>
      mocks.realQuery ? actual.useQuery(options) : { data: mocks.keys, isLoading: false, error: null, refetch: vi.fn() },
    useQueryClient: () => queryClient,
    useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  }
})

let queryClient: QueryClient

function renderManagement() {
  return renderHook(() =>
    useApiKeyManagement({ hasProAccess: true, queryClient, t: (key: string) => key }),
  )
}

beforeEach(() => {
  mocks.keys = []
  mocks.limit = 5
  mocks.realQuery = false
  vi.stubGlobal('fetch', vi.fn())
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  clearStepUpState()
  holdAccount('user-1')
  bindStepUpStateToAccount('user-1')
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
    releaseCreate({ success: true, response: { id: 'account-a-key', key: 'orbit_sk_account_a' } })
    returned = await creation
  })

  expect(returned).toBeNull()
  expect(hasApiKeyCreationGrant()).toBe(true)
})

it('refreshes the profile count and updates the cached key list without invalidating apiKeys', async () => {
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
  queryClient.setQueryData(apiKeyKeys.lists(), [createMockApiKey({ id: 'existing-key', name: 'Existing' })])
  mocks.createApiKey.mockResolvedValue({
    success: true,
    response: { id: 'new-key', name: 'Scoped key', key: 'orbit_sk_new', keyPrefix: 'orb_scoped', scopes: ['habits:read'], isReadOnly: false, expiresAtUtc: null, createdAtUtc: '2026-12-07T19:00:00.000Z' },
  })
  const { result } = renderManagement()
  await act(async () => { await result.current.handleCreateKey({ name: 'Scoped key', scopes: ['habits:read'] }, async () => {}) })
  expect(invalidate).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  expect(invalidate).not.toHaveBeenCalledWith({ queryKey: apiKeyKeys.all })
  const cached = queryClient.getQueryData<{ id: string; key?: string }[]>(apiKeyKeys.lists())
  expect(cached?.map((entry) => entry.id)).toEqual(['new-key', 'existing-key'])
  expect(cached?.[0]).not.toHaveProperty('key')
})

it('shows the new scoped key after Concluído when orbit-api refuses ungranted list refetches with 428', async () => {
  mocks.realQuery = true
  const existing = createMockApiKey({ id: 'key-existing', name: 'Existing key', keyPrefix: 'orb_old' })
  const listFetch = vi.fn(() => hasApiKeyCreationGrant()
    ? Promise.resolve(Response.json([existing], { status: 200 }))
    : Promise.resolve(Response.json({ error: 'Challenge required', errorCode: 'API_KEY_CREATION_CHALLENGE_REQUIRED' }, { status: 428 })))
  vi.stubGlobal('fetch', (input: string) => input.split('?')[0] === API.apiKeys.list ? listFetch() : Promise.resolve(Response.json([])))
  mocks.createApiKey.mockResolvedValue({
    success: true,
    response: { id: 'key-scoped', name: 'Scoped automation', key: 'orb_scoped_secret_once', keyPrefix: 'orb_scoped', scopes: ['habits:read'], isReadOnly: false, expiresAtUtc: null, createdAtUtc: '2026-12-07T19:00:00.000Z' },
  })
  const view = render(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked /></QueryClientProvider>)
  expect(await screen.findByRole('button', { name: 'Existing key, orb_old…' })).toBeInTheDocument()
  await chooseApiKeyCreation('profile.apiKeys.createScoped', 'profile.apiKeys.create')
  fireEvent.change(screen.getByRole('textbox', { name: 'orbitMcp.keyName' }), { target: { value: 'Scoped automation' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'profile.apiKeys.scopeLabel' }), { target: { value: 'habits:read' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'profile.apiKeys.scopeAction' })) })
  expect(await screen.findByText('orb_scoped_secret_once')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'orbitMcp.done' }))
  await waitFor(() => expect(screen.queryByText('orb_scoped_secret_once')).not.toBeInTheDocument())
  expect(screen.queryByText('orbitMcp.apiKeysError')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Scoped automation, orb_scoped…' })).toBeInTheDocument()
  expect(screen.getByText('habits:read')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Existing key, orb_old…' })).toBeInTheDocument()
  view.unmount()
  await reconcileAgentQueries(queryClient)
  expect(listFetch).toHaveBeenCalledTimes(1)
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
