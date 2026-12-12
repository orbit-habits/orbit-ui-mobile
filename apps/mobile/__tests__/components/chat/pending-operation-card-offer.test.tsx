import { astraOfferFixture, offerConversationId } from '@orbit/shared/test-support/astra-offer-fixtures'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { API } from '@orbit/shared/api'
import { IntlMessageFormat } from 'intl-messageformat'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { act, create } from 'react-test-renderer'
import type { GeometryTree } from '../../support/safe-area-geometry'
import { renderedText } from '../../support/react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { apiClient } from '@/lib/api-client'
import { useChatStore } from '@/stores/chat-store'

const state = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<typeof import('react-i18next')>(), useTranslation: () => ({ i18n: { language: state.locale }, t: (key: string, values?: Record<string, string | number>) => {
  const message = key.split('.').reduce<unknown>((current, segment) => typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[segment] : undefined, state.locale === 'en' ? en : ptBR)
  return typeof message === 'string' ? new IntlMessageFormat(message, state.locale).format(values) : key
} }) }))
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { uses24HourClock: false, timeZone: 'UTC' } }) }))

const execution = {
  operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low', confirmationRequirement: 'None',
  status: 'Succeeded', targetId: 'habit-created', targetName: 'Cheat diet',
}
const confirm = vi.fn()

async function mount(send = vi.fn(async () => {})) {
  let tree!: GeometryTree
  await act(() => { tree = create(<PendingOperationCard pendingOperation={makeHeldHabitMessage().pendingOperations![0]!} onConfirmExecute={confirm}
    onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} onSendMessage={send} />) as GeometryTree })
  return { tree, send }
}
async function press(tree: GeometryTree, label: string) {
  const button = tree.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]!
  await act(async () => { await (button.props.onPress as () => unknown)() })
}

beforeEach(() => {
  state.locale = 'en'
  confirm.mockReset()
  vi.mocked(apiClient).mockReset().mockResolvedValue(null)
  useChatStore.setState({ conversationId: offerConversationId, dismissedOfferKeys: [] })
})
afterEach(() => { useChatStore.setState({ conversationId: null, dismissedOfferKeys: [] }) })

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
    expect(apiClient).toHaveBeenCalledWith(API.chat.dismissOffers, expect.objectContaining({ body: JSON.stringify({ conversationId: offerConversationId, offerKeys: [astraOfferFixture.offerKey] }) }))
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
