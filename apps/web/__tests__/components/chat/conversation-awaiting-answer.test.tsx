import { createChatThreadScroll } from '@orbit/shared/hooks'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import type { ChatMessage } from '@orbit/shared/types/chat'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { AstraConversation } from '@/components/chat/conversation'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-conversation-history', () => ({
  useConversationHistory: () => ({ failed: null, confirmationOpen: false, requestDelete: vi.fn(), cancelDelete: vi.fn(), confirmDelete: vi.fn(), loadEarlier: vi.fn(), retry: vi.fn() }),
}))

type ChatController = Parameters<typeof AstraConversation>[0]['chat']

const words = en.shell.composer
const suggestions = [
  { id: 'log', label: 'Log your next habit', onSelect: vi.fn() },
  { id: 'yesterday', label: 'Log yesterday', onSelect: vi.fn() },
]

function chatWith(message: ChatMessage): ChatController {
  return {
    threadScroll: createChatThreadScroll(), scrollToBottom: vi.fn(), chatContainerRef: createRef<HTMLDivElement>(),
    messages: [message], activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
    sendMessage: vi.fn(), isOnline: true, sendError: null, canRetryLastSend: false,
    confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(),
    composerProps: { state: 'idle', words, value: '', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions },
  } as unknown as ChatController
}

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const screenOf = (chat: ChatController) => <QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={en}><div style={{ height: 915, width: 740 }}><AstraConversation chat={chat} /></div></NextIntlClientProvider></QueryClientProvider>
const suggestionLine = () => screen.queryByRole('group', { name: words.suggestionsLabel }) ?? screen.queryByText(suggestions[0]!.label)

afterEach(cleanup)

describe('the line of suggestions over the field', () => {
  it('stays hidden while a change waits for a yes, and comes back after the answer', () => {
    const waiting = makeHeldHabitMessage()
    const { rerender } = render(screenOf(chatWith(waiting)))
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(suggestionLine()).toBeNull()

    rerender(screenOf(chatWith({ ...waiting, pendingOperationStates: { 'held-habit': { status: 'done' } } })))
    expect(suggestionLine()).not.toBeNull()
  })

  it('shows the line after a reply that holds no change', () => {
    render(screenOf(chatWith(makeHeldHabitMessage({ pendingOperations: [] }))))
    expect(suggestionLine()).not.toBeNull()
  })

  it.each(['rejected', 'dismissed'] as const)('comes back when the change is %s', (outcome) => {
    render(screenOf(chatWith({ ...makeHeldHabitMessage(), pendingOperationStates: { 'held-habit': { [outcome]: true } } })))
    expect(suggestionLine()).not.toBeNull()
  })
})
