import { astraOfferFixture, offerConversationId } from '@orbit/shared/test-support/astra-offer-fixtures'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { NextIntlClientProvider } from 'next-intl'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissChatOffers } from '@/app/actions/chat'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { useChatStore } from '@/stores/chat-store'

vi.mock('@/app/actions/chat', () => ({ dismissChatOffers: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { uses24HourClock: false, timeZone: 'UTC' } }) }))

const execution = {
  operationId: 'operation-1', sourceName: 'CreateHabit', riskClass: 'Low', confirmationRequirement: 'None',
  status: 'Succeeded', targetId: 'habit-created', targetName: 'Cheat diet',
}
const confirm = vi.fn()

function mount(locale: 'en' | 'pt-BR', send = vi.fn(async () => {})) {
  render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}>
    <PendingOperationCard pendingOperation={makeHeldHabitMessage().pendingOperations![0]!} onConfirmExecute={confirm}
      onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} onSendMessage={send} />
  </NextIntlClientProvider>)
  return send
}

async function approve(locale: 'en' | 'pt-BR') {
  fireEvent.click(screen.getByRole('button', { name: (locale === 'en' ? en : ptBR).chat.operation.approve }))
}

beforeEach(() => {
  confirm.mockReset()
  useChatStore.setState({ conversationId: offerConversationId, dismissedOfferKeys: [] })
  vi.mocked(dismissChatOffers).mockReset().mockResolvedValue({ ok: true, data: null })
})
afterEach(() => { useChatStore.setState({ conversationId: null, dismissedOfferKeys: [] }) })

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
    expect(dismissChatOffers).toHaveBeenCalledExactlyOnceWith(offerConversationId, [astraOfferFixture.offerKey], null)
  })

  it.each([undefined, null, { kind: 'invented' }])('shows no chip and no error for the response nextAction %j', async nextAction => {
    confirm.mockResolvedValue({ ok: true, response: { operation: execution, nextAction } })
    mount('en')
    await approve('en')
    await waitFor(() => expect(screen.getByText('Done')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: en.chat.offers.dismiss })).not.toBeInTheDocument()
  })
})
