import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockApiKey, createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { chooseApiKeyCreation } from '@/__tests__/support/api-key-creation'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { bindStepUpStateToAccount, clearStepUpState } from '@/lib/step-up-storage'
import { useAuthStore } from '@/stores/auth-store'

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }))
vi.mock('expo-router', () => ({ useRouter: () => router, router }))

const keep = createMockApiKey({ id: 'key-keep', name: 'Keep key', keyPrefix: 'orb_keep' })
const doomed = createMockApiKey({ id: 'key-doomed', name: 'Doomed key', keyPrefix: 'orb_doom' })

let queryClient: QueryClient
let keys: ReturnType<typeof createMockApiKey>[]
let revokeStatus: number
let createPosts: number

const treeText = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ')
const buttonByLabel = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAllByType(PillButton).find((button) => (button.props.label ?? button.props.children) === label)

function revokeResponse(): Response {
  if (revokeStatus !== 200) return Response.json({ error: 'Revoke failed' }, { status: revokeStatus })
  keys = keys.filter((key) => key.id !== doomed.id)
  return new Response(null, { status: 204 })
}

function createResponse(): Response {
  createPosts += 1
  return Response.json({ error: 'Challenge required', errorCode: 'API_KEY_CREATION_CHALLENGE_REQUIRED' }, { status: 428 })
}

function stubApi() {
  const routes: Record<string, () => Response> = {
    [`GET ${API.apiKeys.list}`]: () => Response.json(keys, { status: 200 }),
    [`DELETE ${API.apiKeys.delete(doomed.id)}`]: revokeResponse,
    [`POST ${API.apiKeys.create}`]: createResponse,
    [`POST ${API.apiKeys.requestCreationChallenge}`]: () => Response.json({ message: 'Code sent' }, { status: 200 }),
    [`GET ${API.profile.get}`]: () => Response.json(createMockProfile({ hasProAccess: true }), { status: 200 }),
    [`GET ${API.config.get}`]: () => Response.json(createMockConfigResponse(), { status: 200 }),
  }
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    const route = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    const respond = routes[route]
    return respond ? Promise.resolve(respond()) : Promise.reject(new Error(`Unexpected request: ${route}`))
  })
}

async function renderSection(): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked /></QueryClientProvider>)
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(treeText(tree)).toContain('Keep key'))
  return tree
}

async function revoke(tree: ReactTestRenderer, name: string) {
  const trigger = tree.root.findAll((node) => node.props.accessibilityLabel === `profile.apiKeys.revokeNamed:${JSON.stringify({ name })}` && typeof node.props.onPress === 'function')[0]!
  await act(() => { (trigger.props.onPress as () => void)() })
  await act(() => { (buttonByLabel(tree, 'orbitMcp.revoke')!.props.onClick as () => void)() })
}

beforeEach(async () => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  keys = [keep, doomed]
  revokeStatus = 200
  createPosts = 0
  router.push.mockReset()
  stubApi()
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
  clearStepUpState()
  bindStepUpStateToAccount('user-1')
})

afterEach(async () => {
  clearStepUpState()
  queryClient.clear()
  await clearAllTokens()
  useAuthStore.setState({ user: null, sessionPhase: 'signed-out', isAuthenticated: false, isLoading: false, expiresAt: null })
  vi.unstubAllGlobals()
})

it('removes a revoked key from the list', async () => {
  const tree = await renderSection()
  expect(treeText(tree)).toContain('Doomed key')
  await revoke(tree, 'Doomed key')
  await vi.waitFor(() => expect(treeText(tree)).not.toContain('Doomed key'))
  expect(treeText(tree)).toContain('Keep key')
  await act(() => { tree.unmount() })
})

it('keeps a key in the list when its revoke fails, and shows no error text because mobile has none', async () => {
  revokeStatus = 500
  const tree = await renderSection()
  await revoke(tree, 'Doomed key')
  await vi.waitFor(() => expect(buttonByLabel(tree, 'orbitMcp.revoke')).toBeUndefined())
  expect(treeText(tree)).toContain('Doomed key')
  expect(treeText(tree)).toContain('Keep key')
  expect(treeText(tree)).not.toContain('toast.errors.server')
  await act(() => { tree.unmount() })
})

it('opens the e-mail code step instead of the key form when no creation grant is held', async () => {
  const tree = await renderSection()
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith('/step-up?operation=keys'))
  expect(tree.root.findAllByType(Input).find((input) => input.props.label === 'orbitMcp.keyName')).toBeUndefined()
  expect(createPosts).toBe(0)
  await act(() => { tree.unmount() })
})
