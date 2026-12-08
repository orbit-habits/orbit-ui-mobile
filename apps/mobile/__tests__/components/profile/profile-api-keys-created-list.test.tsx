import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { reconcileAgentQueries } from '@orbit/shared/hooks'
import { createMockApiKey, createMockApiKeyCreateResponse, createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { chooseApiKeyCreation } from '@/__tests__/support/api-key-creation'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { bindStepUpStateToAccount, clearStepUpState, hasApiKeyCreationGrant, markStepUpVerified } from '@/lib/step-up-storage'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), router: { replace: vi.fn() } }))

let queryClient: QueryClient
const treeText = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ')
const buttonByLabel = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAllByType(PillButton).find((button) => (button.props.label ?? button.props.children) === label)!

beforeEach(async () => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
  clearStepUpState()
  bindStepUpStateToAccount('user-1')
  markStepUpVerified('keys')
})

afterEach(async () => {
  clearStepUpState()
  queryClient.clear()
  await clearAllTokens()
  useAuthStore.setState({ user: null, sessionPhase: 'signed-out', isAuthenticated: false, isLoading: false, expiresAt: null })
  vi.unstubAllGlobals()
})

it('shows the new scoped key after Concluído on mobile when ungranted GET /api/api-keys fails with 428', async () => {
  const existing = createMockApiKey({ id: 'key-existing', name: 'Existing mobile key', keyPrefix: 'orb_old' })
  const created = createMockApiKeyCreateResponse({ id: 'key-scoped', name: 'Mobile scoped', key: 'orb_mobile_secret_once', keyPrefix: 'orb_mob', scopes: ['habits:read'] })
  let listReads = 0
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    const method = (init?.method ?? 'GET').toUpperCase()
    if (path === API.apiKeys.list && method === 'GET') {
      listReads += 1
      return Promise.resolve(hasApiKeyCreationGrant()
        ? Response.json([existing], { status: 200 })
        : Response.json({ error: 'Challenge required', errorCode: 'API_KEY_CREATION_CHALLENGE_REQUIRED' }, { status: 428 }))
    }
    if (path === API.apiKeys.create && method === 'POST') return Promise.resolve(Response.json(created, { status: 201 }))
    if (path === API.profile.get && method === 'GET') return Promise.resolve(Response.json(createMockProfile({ hasProAccess: true }), { status: 200 }))
    if (path === API.config.get && method === 'GET') return Promise.resolve(Response.json(createMockConfigResponse(), { status: 200 }))
    return Promise.reject(new Error(`Unexpected request: ${method} ${path}`))
  })
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked /></QueryClientProvider>)
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(treeText(tree)).toContain('Existing mobile key'))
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
