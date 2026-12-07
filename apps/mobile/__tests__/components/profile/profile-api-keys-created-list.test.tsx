import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { reconcileAgentQueries } from '@orbit/shared/hooks'
import { ApiClientError } from '@orbit/shared/utils'
import { createMockApiKey, createMockProfile } from '@orbit/shared/__tests__/factories'
import { chooseApiKeyCreation } from '@/__tests__/support/api-key-creation'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { bindStepUpStateToAccount, clearStepUpState, hasApiKeyCreationGrant, markStepUpVerified } from '@/lib/step-up-storage'

const mocks = vi.hoisted(() => ({ apiClient: vi.fn() }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/api-client', () => ({ apiClient: (...args: unknown[]) => mocks.apiClient(...args) }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { limits: { maxActiveApiKeys: 5 } } }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: vi.fn() }))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: Object.assign(
    (selector: (state: unknown) => unknown) => selector({ user: { userId: 'user-1' }, sessionPhase: 'signed-in' }),
    { getState: () => ({ user: { userId: 'user-1' }, sessionPhase: 'signed-in' }) },
  ),
}))

let queryClient: QueryClient
const treeText = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ')
const buttonByLabel = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAllByType(PillButton).find((button) => (button.props.label ?? button.props.children) === label)!

beforeEach(() => {
  mocks.apiClient.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  clearStepUpState()
  bindStepUpStateToAccount('user-1')
  markStepUpVerified('keys')
})

afterEach(() => {
  clearStepUpState()
  queryClient.clear()
})

it('shows the new scoped key after Concluído on mobile when ungranted GET /api/api-keys fails with 428', async () => {
  const existing = createMockApiKey({ id: 'key-existing', name: 'Existing mobile key', keyPrefix: 'orb_old' })
  let listReads = 0
  mocks.apiClient.mockImplementation((endpoint: string, options?: { method?: string }) => {
    if (endpoint === API.apiKeys.list && (!options?.method || options.method === 'GET')) {
      listReads += 1
      return hasApiKeyCreationGrant()
        ? Promise.resolve([existing])
        : Promise.reject(new ApiClientError(428, 'Challenge required', { code: 'API_KEY_CREATION_CHALLENGE_REQUIRED' }))
    }
    if (endpoint === API.apiKeys.create && options?.method === 'POST') {
      return Promise.resolve({ id: 'key-scoped', name: 'Mobile scoped', key: 'orb_mobile_secret_once', keyPrefix: 'orb_mob', scopes: ['habits:read'], isReadOnly: false, expiresAtUtc: null, createdAtUtc: '2026-12-07T19:00:00.000Z' })
    }
    if (endpoint === API.profile.get) return Promise.resolve(createMockProfile({ hasProAccess: true }))
    return Promise.reject(new Error(`Unexpected endpoint: ${endpoint}`))
  })

  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked /></QueryClientProvider>)
    await Promise.resolve()
  })
  expect(treeText(tree)).toContain('Existing mobile key')
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  await act(() => {
    ;(tree.root.findAllByType(Input).find((input) => input.props.label === 'orbitMcp.keyName')!.props.onChange as (value: string) => void)('Mobile scoped')
    ;(tree.root.findAllByType(Input).find((input) => input.props.label === 'profile.apiKeys.scopeLabel')!.props.onChange as (value: string) => void)('habits:read')
  })
  await act(async () => { await (buttonByLabel(tree, 'profile.apiKeys.scopeAction').props.onClick as () => Promise<void>)() })
  expect(treeText(tree)).toContain('orb_mobile_secret_once')
  await act(() => { (buttonByLabel(tree, 'orbitMcp.done').props.onClick as () => void)() })

  const afterDone = treeText(tree)
  expect(afterDone).not.toContain('orb_mobile_secret_once')
  expect(afterDone).not.toContain('orbitMcp.apiKeysError')
  expect(afterDone).toContain('Mobile scoped')
  expect(afterDone).toContain('orb_mob…')
  expect(afterDone).toContain('habits:read')
  expect(afterDone).toContain('Existing mobile key')
  await act(() => { tree.unmount() })
  await reconcileAgentQueries(queryClient)
  expect(listReads).toBe(1)
})
