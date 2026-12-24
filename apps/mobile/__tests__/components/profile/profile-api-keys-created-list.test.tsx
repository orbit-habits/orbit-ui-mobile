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

const checkScope = (tree: ReactTestRenderer) =>
  (tree.root.findAll((node) => node.props.label === 'profile.apiKeys.scopes.readHabits' && typeof node.props.onChange === 'function' && 'checked' in node.props)[0]!.props.onChange as (checked: boolean) => void)(true)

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

it.each([
  { firstRead: 200, error: false, reads: 1 },
  { firstRead: 500, error: true, reads: 3 },
])('after Concluído on mobile with a first list read of $firstRead, shows the load error: $error (ungranted reads get 428)', async ({ firstRead, error, reads }) => {
  const existing = createMockApiKey({ id: 'key-existing', name: 'Existing mobile key', keyPrefix: 'orb_old' })
  const created = createMockApiKeyCreateResponse({ id: 'key-scoped', name: 'Mobile scoped', key: 'orb_mobile_secret_once', keyPrefix: 'orb_mob', scopes: ['read_habits'] })
  let listReads = 0
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    const method = (init?.method ?? 'GET').toUpperCase()
    if (path === API.apiKeys.list && method === 'GET') {
      listReads += 1
      if (listReads === 1 && firstRead !== 200) return Promise.resolve(new Response(null, { status: firstRead }))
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
    tree = create(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked top={null} onBack={() => undefined} onMcp={() => undefined} /></QueryClientProvider>)
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(treeText(tree)).toContain(error ? 'orbitMcp.apiKeysError' : 'Existing mobile key'))
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  const nameField = tree.root.findAllByType(Input).find((input) => input.props.label === 'orbitMcp.keyName')
  if (!nameField) throw new Error(`No name field: ${treeText(tree).slice(0, 300)}`)
  await act(() => { ;(nameField.props.onChange as (value: string) => void)('Mobile scoped') })
  const press = (label: string) => act(async () => { await (buttonByLabel(tree, label).props.onPress as () => Promise<void>)() })
  await press('common.continue')
  await chooseApiKeyCreation(tree, 'orbitMcp.permReadWrite')
  await act(() => { checkScope(tree) })
  await press('common.continue')
  await chooseApiKeyCreation(tree, 'common.never')
  expect(treeText(tree)).toContain('orb_mobile_secret_once')
  await act(() => { (buttonByLabel(tree, 'orbitMcp.done').props.onPress as () => void)() })
  await vi.waitFor(() => expect(treeText(tree).includes('orbitMcp.apiKeysError')).toBe(error))
  const afterDone = treeText(tree)
  expect(afterDone).not.toContain('orb_mobile_secret_once')
  for (const text of ['Mobile scoped', 'read_habits', 'Existing mobile key']) expect(afterDone.includes(text), `${text} in ${afterDone.slice(0, 500)}`).toBe(!error)
  await act(() => { tree.unmount() })
  await (error ? expect(reconcileAgentQueries(queryClient)).rejects.toMatchObject({ status: 428 }) : reconcileAgentQueries(queryClient))
  expect(listReads).toBe(reads)
})
