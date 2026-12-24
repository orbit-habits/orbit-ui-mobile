import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockApiKey, createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { holdAccount, resetAuthStore } from '@/__tests__/support/account-change'
import { openApiKeyCreation } from '@/__tests__/support/api-key-creation'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { bindStepUpStateToAccount, clearStepUpState, markStepUpVerified } from '@/lib/step-up-storage'

const { mockCookieStore, router } = vi.hoisted(() => ({ mockCookieStore: { get: vi.fn(), set: vi.fn() }, router: { push: vi.fn(), replace: vi.fn() } }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: () => Promise.resolve(mockCookieStore) }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => router,
}))

const keep = createMockApiKey({ id: 'key-keep', name: 'Keep key', keyPrefix: 'orb_keep' })
const doomed = createMockApiKey({ id: 'key-doomed', name: 'Doomed key', keyPrefix: 'orb_doom' })

let queryClient: QueryClient
let keys: ReturnType<typeof createMockApiKey>[]
let revokeStatus: number
let createPosts: number
let revokeDeletes: number
let challengeStatus: number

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
  const routes: Record<string, () => Response> = {
    [`GET ${API.apiKeys.list}`]: () => Response.json(keys, { status: 200 }),
    [`DELETE ${API.apiKeys.delete(doomed.id)}`]: revokeResponse,
    [`POST ${API.apiKeys.create}`]: createResponse,
    [`POST ${API.apiKeys.requestCreationChallenge}`]: () => Response.json(challengeStatus === 200 ? { message: 'Code sent' } : { error: 'Challenge failed' }, { status: challengeStatus }),
    [`GET ${API.profile.get}`]: () => Response.json(createMockProfile({ hasProAccess: true }), { status: 200 }),
    [`GET ${API.config.get}`]: () => Response.json(createMockConfigResponse(), { status: 200 }),
  }
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    const path = new URL(url, 'http://localhost').pathname
    const route = `${(init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()} ${path}`
    const respond = routes[route]
    return respond ? Promise.resolve(respond()) : Promise.reject(new Error(`Unexpected request: ${route}`))
  })
}

function renderSection() {
  return render(
    <NextIntlClientProvider locale="pt-BR" messages={ptBR}>
      <QueryClientProvider client={queryClient}>
        <ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked top={null} onBack={() => {}} onMcp={() => {}} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}

async function revoke(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', name) }))
  fireEvent.click(await screen.findByRole('button', { name: ptBR.orbitMcp.revoke }))
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  keys = [keep, doomed]
  revokeStatus = 200
  createPosts = 0
  revokeDeletes = 0
  challengeStatus = 200
  router.push.mockReset()
  mockCookieStore.get.mockImplementation((name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined))
  stubApi()
  clearStepUpState()
  holdAccount('user-1')
  bindStepUpStateToAccount('user-1')
})

afterEach(async () => {
  cleanup()
  clearStepUpState()
  queryClient.clear()
  vi.stubGlobal('fetch', vi.fn())
  await resetAuthStore()
  mockCookieStore.get.mockReset()
  vi.unstubAllGlobals()
})

it('removes a revoked key from the list', async () => {
  renderSection()
  expect(await screen.findByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Doomed key') })).toBeInTheDocument()
  await revoke('Doomed key')
  await waitFor(() => expect(screen.queryByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Doomed key') })).not.toBeInTheDocument())
  expect(screen.getByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Keep key') })).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('shows the revoke error on a failed revoke and hides it when the next revoke is confirmed', async () => {
  revokeStatus = 500
  renderSection()
  await revoke('Doomed key')
  expect(await screen.findByRole('alert')).toHaveTextContent(ptBR.toast.errors.server)
  expect(screen.getByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Doomed key') })).toBeInTheDocument()

  revokeStatus = 200
  await revoke('Doomed key')
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  await waitFor(() => expect(screen.queryByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Doomed key') })).not.toBeInTheDocument())
})

it('opens the e-mail code step instead of the key form when no creation grant is held', async () => {
  renderSection()
  expect(await screen.findByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Keep key') })).toBeInTheDocument()
  openApiKeyCreation(ptBR.profile.apiKeys.createScoped)
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/step-up?operation=keys'))
  expect(screen.queryByRole('textbox', { name: ptBR.orbitMcp.keyName })).not.toBeInTheDocument()
  expect(createPosts).toBe(0)
})

it('opens the e-mail code step when a revoke answers the challenge error, with no dead-end error', async () => {
  revokeStatus = 428
  renderSection()
  await revoke('Doomed key')
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/step-up?operation=keys'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Doomed key') })).toBeInTheDocument()
})

it('revokes the same key after the correct code and drops it from the list', async () => {
  revokeStatus = 428
  const first = renderSection()
  await revoke('Doomed key')
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/step-up?operation=keys'))
  first.unmount()

  revokeStatus = 200
  markStepUpVerified('keys')
  renderSection()
  await waitFor(() => expect(screen.queryByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Doomed key') })).not.toBeInTheDocument())
  expect(revokeDeletes).toBe(2)
  expect(screen.getByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Keep key') })).toBeInTheDocument()
})

it('revokes nothing on a later verification when the code request of a revoke failed', async () => {
  revokeStatus = 428
  challengeStatus = 500
  const first = renderSection()
  await revoke('Doomed key')
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(router.push).not.toHaveBeenCalled()
  first.unmount()

  revokeStatus = 200
  markStepUpVerified('keys')
  renderSection()
  expect(await screen.findByRole('button', { name: ptBR.profile.apiKeys.revokeNamed.replace('{name}', 'Doomed key') })).toBeInTheDocument()
  expect(revokeDeletes).toBe(1)
})
