import { astraOfferFixture, offerConversationId } from '@orbit/shared/test-support/astra-offer-fixtures'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { API } from '@orbit/shared/api'
import { IntlMessageFormat } from 'intl-messageformat'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, create } from 'react-test-renderer'
import type { GeometryTree } from '../../support/safe-area-geometry'
import { renderedText } from '../../support/react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useAuthStore } from '@/stores/auth-store'
import { useChatStore } from '@/stores/chat-store'

const state = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<typeof import('react-i18next')>(), useTranslation: () => ({ i18n: { language: state.locale }, t: (key: string, values?: Record<string, string | number>) => {
  const message = key.split('.').reduce<unknown>((current, segment) => typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[segment] : undefined, state.locale === 'en' ? en : ptBR)
  return typeof message === 'string' ? new IntlMessageFormat(message, state.locale).format(values) : key
} }) }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

let queryClient: QueryClient
let dismissRequests: { body: unknown }[]

function stubApi() {
  const routes: Record<string, (init?: RequestInit) => Response> = {
    [`GET ${API.profile.get}`]: () => Response.json(createMockProfile({ language: state.locale as 'en' | 'pt-BR' }), { status: 200 }),
    [`POST ${API.chat.dismissOffers}`]: (init) => {
      dismissRequests.push({ body: JSON.parse(init?.body as string) })
      return new Response(null, { status: 204 })
    },
  }
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    const route = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    const respond = routes[route]
    return respond ? Promise.resolve(respond(init)) : Promise.reject(new Error(`Unexpected request: ${route}`))
  })
}

const execution = {
  operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low', confirmationRequirement: 'None',
  status: 'Succeeded', targetId: 'habit-created', targetName: 'Cheat diet',
}
const confirm = vi.fn()

async function mount(send = vi.fn(async () => {})) {
  let tree!: GeometryTree
  await act(() => { tree = create(<QueryClientProvider client={queryClient}><PendingOperationCard pendingOperation={makeHeldHabitMessage().pendingOperations![0]!} onConfirmExecute={confirm}
    onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} onSendMessage={send} /></QueryClientProvider>) as GeometryTree })
  return { tree, send }
}
async function press(tree: GeometryTree, label: string) {
  const button = tree.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]!
  await act(async () => { await (button.props.onPress as () => unknown)() })
}

beforeEach(async () => {
  state.locale = 'en'
  confirm.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  dismissRequests = []
  stubApi()
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
  useChatStore.setState({ conversationId: offerConversationId, dismissedOfferKeys: [] })
})
afterEach(async () => {
  useChatStore.setState({ conversationId: null, dismissedOfferKeys: [] })
  queryClient.clear()
  await clearAllTokens()
  useAuthStore.setState({ user: null, sessionPhase: 'signed-out', isAuthenticated: false, isLoading: false, expiresAt: null })
  vi.unstubAllGlobals()
})

describe('the offer under an approved card on Android', () => {
  it.each(['en', 'pt-BR'] as const)('shows the execute response chip in %s and sends the select on a tap', async locale => {
    state.locale = locale
    const messages = locale === 'en' ? en : ptBR
    confirm.mockResolvedValue({ ok: true, response: { operation: execution, nextAction: { ...astraOfferFixture, kind: 'preparePreview' } } })
    const { tree, send } = await mount()
    expect(renderedText(tree.toJSON())).not.toContain(astraOfferFixture.label)
    await press(tree, messages.chat.operation.approve)
    expect(renderedText(tree.toJSON())).toContain(astraOfferFixture.label)
    await press(tree, astraOfferFixture.label)
    expect(send).toHaveBeenCalledExactlyOnceWith(astraOfferFixture.prompt, { selectedOfferKey: astraOfferFixture.offerKey })
    expect(confirm).toHaveBeenCalledOnce()
    await act(() => tree.unmount())
  })

  it('sends the dismiss and hides the chip', async () => {
    confirm.mockResolvedValue({ ok: true, response: { operation: execution, nextAction: astraOfferFixture } })
    const { tree } = await mount()
    await press(tree, en.chat.operation.approve)
    expect(renderedText(tree.toJSON())).toContain(astraOfferFixture.label)
    await press(tree, en.chat.offers.dismiss)
    await vi.waitFor(() => expect(dismissRequests).toEqual([{ body: { conversationId: offerConversationId, offerKeys: [astraOfferFixture.offerKey] } }]))
    expect(renderedText(tree.toJSON())).not.toContain(astraOfferFixture.label)
    await act(() => tree.unmount())
  })

  describe.each([undefined, null, { kind: 'invented' }])('with the response nextAction %j', nextAction => {
    it('shows no chip and no error', async () => {
      confirm.mockResolvedValue({ ok: true, response: { operation: execution, nextAction } })
      const { tree } = await mount()
      await press(tree, en.chat.operation.approve)
      expect(renderedText(tree.toJSON())).toContain('Done')
      expect(renderedText(tree.toJSON())).not.toContain(en.chat.offers.dismiss)
      await act(() => tree.unmount())
    })
  })
})
