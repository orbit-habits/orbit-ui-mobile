import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { reconcileAgentQueries } from '@orbit/shared/hooks'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockApiKey, createMockApiKeyCreateResponse, createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { holdAccount, resetAuthStore } from '@/__tests__/support/account-change'
import { chooseApiKeyCreation } from '@/__tests__/support/api-key-creation'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { bindStepUpStateToAccount, clearStepUpState, hasApiKeyCreationGrant, markStepUpVerified } from '@/lib/step-up-storage'

const { mockCookieStore } = vi.hoisted(() => ({ mockCookieStore: { get: vi.fn(), set: vi.fn() } }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: () => Promise.resolve(mockCookieStore) }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

let queryClient: QueryClient

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mockCookieStore.get.mockImplementation((name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined))
  vi.stubGlobal('fetch', vi.fn())
  clearStepUpState()
  holdAccount('user-1')
  bindStepUpStateToAccount('user-1')
  markStepUpVerified('keys')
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

it.each([
  { firstRead: 200, error: false, reads: 1 },
  { firstRead: 500, error: true, reads: 3 },
])('after Concluído with a first list read of $firstRead, shows the load error: $error (ungranted reads get 428)', async ({ firstRead, error, reads }) => {
  const existing = createMockApiKey({ id: 'key-existing', name: 'Existing key', keyPrefix: 'orb_old' })
  const created = createMockApiKeyCreateResponse({ id: 'key-scoped', name: 'Scoped automation', key: 'orb_scoped_secret_once', keyPrefix: 'orb_scoped', scopes: ['habits:read'] })
  let listReads = 0
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    const path = new URL(url, 'http://localhost').pathname
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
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
  const view = render(
    <NextIntlClientProvider locale="pt-BR" messages={ptBR}>
      <QueryClientProvider client={queryClient}>
        <ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  expect(await (error ? screen.findByText(ptBR.orbitMcp.apiKeysError) : screen.findByRole('button', { name: 'Existing key, orb_old…' }))).toBeInTheDocument()
  await chooseApiKeyCreation(ptBR.profile.apiKeys.createScoped, ptBR.profile.apiKeys.create)
  fireEvent.change(screen.getByRole('textbox', { name: ptBR.orbitMcp.keyName }), { target: { value: 'Scoped automation' } })
  fireEvent.change(screen.getByRole('textbox', { name: ptBR.profile.apiKeys.scopeLabel }), { target: { value: 'habits:read' } })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: ptBR.profile.apiKeys.scopeAction })) })
  expect(await screen.findByText('orb_scoped_secret_once')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: ptBR.orbitMcp.done }))
  await waitFor(() => expect(screen.queryByText('orb_scoped_secret_once')).not.toBeInTheDocument())
  await waitFor(() => expect(screen.queryByText(ptBR.orbitMcp.apiKeysError) !== null).toBe(error))
  expect(screen.queryByRole('button', { name: 'Scoped automation, orb_scoped…' }) !== null).toBe(!error)
  expect(screen.queryByText('habits:read') !== null).toBe(!error)
  expect(screen.queryByRole('button', { name: 'Existing key, orb_old…' }) !== null).toBe(!error)
  view.unmount()
  await (error ? expect(reconcileAgentQueries(queryClient)).rejects.toMatchObject({ status: 428 }) : reconcileAgentQueries(queryClient))
  expect(listReads).toBe(reads)
})
