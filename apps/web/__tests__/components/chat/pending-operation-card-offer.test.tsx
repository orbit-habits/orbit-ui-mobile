import { astraOfferFixture, offerConversationId } from '@orbit/shared/test-support/astra-offer-fixtures'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { holdAccount, resetAuthStore } from '@/__tests__/support/account-change'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { useChatStore } from '@/stores/chat-store'

const { mockCookieStore } = vi.hoisted(() => ({ mockCookieStore: { get: vi.fn(), set: vi.fn() } }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: () => Promise.resolve(mockCookieStore) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

let queryClient: QueryClient
let dismissBodies: unknown[]

function stubApi() {
  const routes: Record<string, (init?: RequestInit) => Response> = {
    [`GET ${API.profile.get}`]: () => Response.json(createMockProfile(), { status: 200 }),
    [`POST ${API.chat.dismissOffers}`]: (init) => {
      dismissBodies.push(JSON.parse(init?.body as string))
      return new Response(null, { status: 204 })
    },
  }
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    const route = `${(init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()} ${new URL(url, 'http://localhost').pathname}`
    const respond = routes[route]
    return respond ? Promise.resolve(respond(init)) : Promise.reject(new Error(`Unexpected request: ${route}`))
  })
}

const execution = {
  operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low', confirmationRequirement: 'None',
  status: 'Succeeded', targetId: 'habit-created', targetName: 'Cheat diet',
}
const confirm = vi.fn()

function mount(locale: 'en' | 'pt-BR', send = vi.fn(async () => {})) {
  render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}>
    <QueryClientProvider client={queryClient}>
      <PendingOperationCard pendingOperation={makeHeldHabitMessage().pendingOperations![0]!} onConfirmExecute={confirm}
        onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} onSendMessage={send} />
    </QueryClientProvider>
  </NextIntlClientProvider>)
  return send
}

async function approve(locale: 'en' | 'pt-BR') {
  fireEvent.click(screen.getByRole('button', { name: (locale === 'en' ? en : ptBR).chat.operation.approve }))
}

beforeEach(() => {
  confirm.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  dismissBodies = []
  mockCookieStore.get.mockImplementation((name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined))
  stubApi()
  holdAccount('user-1')
  useChatStore.setState({ conversationId: offerConversationId, dismissedOfferKeys: [] })
})
afterEach(async () => {
  cleanup()
  queryClient.clear()
  useChatStore.setState({ conversationId: null, dismissedOfferKeys: [] })
  vi.stubGlobal('fetch', vi.fn())
  await resetAuthStore()
  mockCookieStore.get.mockReset()
  vi.unstubAllGlobals()
})

describe('the offer under an approved card', () => {
  it.each(['en', 'pt-BR'] as const)('shows the execute response chip in %s and sends the select on a tap', async locale => {
    confirm.mockResolvedValue({ ok: true, response: { operation: execution, nextAction: { ...astraOfferFixture, kind: 'preparePreview' } } })
    const send = mount(locale)
    expect(screen.queryByRole('button', { name: astraOfferFixture.label })).not.toBeInTheDocument()
    await approve(locale)
    fireEvent.click(await screen.findByRole('button', { name: astraOfferFixture.label }))
    await waitFor(() => expect(send).toHaveBeenCalledExactlyOnceWith(astraOfferFixture.prompt, { selectedOfferKey: astraOfferFixture.offerKey }))
    expect(confirm).toHaveBeenCalledOnce()
  })

  it('sends the dismiss and hides the chip', async () => {
    confirm.mockResolvedValue({ ok: true, response: { operation: execution, nextAction: astraOfferFixture } })
    mount('en')
    await approve('en')
    await screen.findByRole('button', { name: astraOfferFixture.label })
    fireEvent.click(screen.getByRole('button', { name: en.chat.offers.dismiss }))
    await waitFor(() => expect(screen.queryByRole('button', { name: astraOfferFixture.label })).not.toBeInTheDocument())
    await waitFor(() => expect(dismissBodies).toEqual([{ conversationId: offerConversationId, offerKeys: [astraOfferFixture.offerKey] }]))
  })

  it.each([undefined, null, { kind: 'invented' }])('shows no chip and no error for the response nextAction %j', async nextAction => {
    confirm.mockResolvedValue({ ok: true, response: { operation: execution, nextAction } })
    mount('en')
    await approve('en')
    await waitFor(() => expect(screen.getByText('Done')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: en.chat.offers.dismiss })).not.toBeInTheDocument()
  })
})
