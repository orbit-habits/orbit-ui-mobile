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
import { bindStepUpStateToAccount, clearStepUpState, markStepUpVerified } from '@/lib/step-up-storage'
import { useAuthStore } from '@/stores/auth-store'

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }))
vi.mock('expo-router', () => ({ useRouter: () => router, router }))

const keep = createMockApiKey({ id: 'key-keep', name: 'Keep key', keyPrefix: 'orb_keep' })
const doomed = createMockApiKey({ id: 'key-doomed', name: 'Doomed key', keyPrefix: 'orb_doom' })

let queryClient: QueryClient
let keys: ReturnType<typeof createMockApiKey>[]
let revokeStatus: number
let revokeGate: Promise<void>
let createPosts: number
let revokeDeletes: number
let challengeStatus: number

const treeText = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map((node) => node.props.children).flat().join(' ')
const alertTexts = (tree: ReactTestRenderer) =>
  tree.root.findAllByType(Text).filter((node) => node.props.accessibilityRole === 'alert').map((node) => node.props.children)
const buttonByLabel = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAllByType(PillButton).find((button) => (button.props.label ?? button.props.children) === label)

function revokeResponse(): Response {
  revokeDeletes += 1
  if (revokeStatus === 428) return Response.json({ error: 'Challenge required', errorCode: 'API_KEY_CREATION_CHALLENGE_REQUIRED' }, { status: 428 })
  if (revokeStatus !== 200) return Response.json({ error: 'Revoke failed' }, { status: revokeStatus })
  keys = keys.filter((key) => key.id !== doomed.id)
  return new Response(null, { status: 204 })
}

function createResponse(): Response {
  createPosts += 1
  return Response.json({ error: 'Challenge required', errorCode: 'API_KEY_CREATION_CHALLENGE_REQUIRED' }, { status: 428 })
}

function stubApi() {
  const routes: Record<string, () => Response | Promise<Response>> = {
    [`GET ${API.apiKeys.list}`]: () => Response.json(keys, { status: 200 }),
    [`DELETE ${API.apiKeys.delete(doomed.id)}`]: () => revokeGate.then(revokeResponse),
    [`POST ${API.apiKeys.create}`]: createResponse,
    [`POST ${API.apiKeys.requestCreationChallenge}`]: () => Response.json(challengeStatus === 200 ? { message: 'Code sent' } : { error: 'Challenge failed' }, { status: challengeStatus }),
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
    tree = create(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked top={null} onBack={() => undefined} onMcp={() => undefined} /></QueryClientProvider>)
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(treeText(tree)).toContain('Keep key'))
  return tree
}

async function revoke(tree: ReactTestRenderer, name: string) {
  const trigger = tree.root.findAll((node) => node.props.accessibilityLabel === `profile.apiKeys.revokeNamed:${JSON.stringify({ name })}` && typeof node.props.onPress === 'function')[0]!
  await act(() => { (trigger.props.onPress as () => void)() })
  await act(() => { (buttonByLabel(tree, 'orbitMcp.revoke')!.props.onPress as () => void)() })
}

beforeEach(async () => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  keys = [keep, doomed]
  revokeStatus = 200
  revokeGate = Promise.resolve()
  createPosts = 0
  revokeDeletes = 0
  challengeStatus = 200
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
  expect(alertTexts(tree)).toEqual([])
  await act(() => { tree.unmount() })
})

it('shows the revoke error on a failed revoke and hides it when the next revoke is confirmed', async () => {
  revokeStatus = 500
  const tree = await renderSection()
  await revoke(tree, 'Doomed key')
  await vi.waitFor(() => expect(alertTexts(tree)).toEqual(['toast.errors.server']))
  expect(treeText(tree)).toContain('Doomed key')
  expect(treeText(tree)).toContain('Keep key')

  let release!: () => void
  revokeGate = new Promise((resolve) => { release = resolve })
  revokeStatus = 200
  await revoke(tree, 'Doomed key')
  expect(alertTexts(tree)).toEqual([])
  await act(() => { release() })
  await vi.waitFor(() => expect(treeText(tree)).not.toContain('Doomed key'))
  expect(alertTexts(tree)).toEqual([])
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

it('says that the person asked too often when the server refuses the e-mail code for that', async () => {
  challengeStatus = 429
  const tree = await renderSection()
  await chooseApiKeyCreation(tree, 'profile.apiKeys.createScoped')
  await vi.waitFor(() => expect(alertTexts(tree)).toEqual(['toast.errors.tooManyRequests']))
  expect(router.push).not.toHaveBeenCalled()
  await act(() => { tree.unmount() })
})

it('opens the e-mail code step when a revoke answers the challenge error, with no dead-end error', async () => {
  revokeStatus = 428
  const tree = await renderSection()
  await revoke(tree, 'Doomed key')
  await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith('/step-up?operation=keys'))
  expect(alertTexts(tree)).toEqual([])
  expect(treeText(tree)).toContain('Doomed key')
  await act(() => { tree.unmount() })
})

it('revokes the same key after the correct code and drops it from the list', async () => {
  revokeStatus = 428
  const first = await renderSection()
  await revoke(first, 'Doomed key')
  await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith('/step-up?operation=keys'))
  await act(() => { first.unmount() })

  revokeStatus = 200
  markStepUpVerified('keys')
  const tree = await renderSection()
  await vi.waitFor(() => expect(treeText(tree)).not.toContain('Doomed key'))
  expect(revokeDeletes).toBe(2)
  expect(treeText(tree)).toContain('Keep key')
  await act(() => { tree.unmount() })
})

it('revokes nothing on a later verification when the code request of a revoke failed', async () => {
  revokeStatus = 428
  challengeStatus = 500
  const first = await renderSection()
  await revoke(first, 'Doomed key')
  await vi.waitFor(() => expect(alertTexts(first).length).toBeGreaterThan(0))
  expect(router.push).not.toHaveBeenCalled()
  await act(() => { first.unmount() })

  revokeStatus = 200
  markStepUpVerified('keys')
  const tree = await renderSection()
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
  expect(treeText(tree)).toContain('Doomed key')
  expect(revokeDeletes).toBe(1)
  await act(() => { tree.unmount() })
})

it('revokes nothing when the person leaves the code step and verifies later for a new key', async () => {
  revokeStatus = 428
  const first = await renderSection()
  await revoke(first, 'Doomed key')
  await vi.waitFor(() => expect(router.push).toHaveBeenCalledTimes(1))
  await chooseApiKeyCreation(first, 'profile.apiKeys.createScoped')
  await vi.waitFor(() => expect(router.push).toHaveBeenCalledTimes(2))
  await act(() => { first.unmount() })

  revokeStatus = 200
  markStepUpVerified('keys')
  const tree = await renderSection()
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
  expect(treeText(tree)).toContain('Doomed key')
  expect(revokeDeletes).toBe(1)
  await act(() => { tree.unmount() })
})
