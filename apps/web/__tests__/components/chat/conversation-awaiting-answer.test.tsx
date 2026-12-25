import { createChatThreadScroll } from '@orbit/shared/hooks'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import type { ChatMessage } from '@orbit/shared/types/chat'
import { makeHeldHabitMessage, questionBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import { AstraConversation } from '@/components/chat/conversation'

vi.mock('next/navigation', () => { const router = { push: vi.fn() }; return { useRouter: () => router } })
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
    sendMessage: vi.fn(), handleBreakdownConfirmed: vi.fn(), blockAnswerInteraction: { isOnline: true, isSending: false, atMessageLimit: false, dailyBudgetReached: false, limitReason: '', allowance: 100, send: vi.fn(), close: vi.fn() }, isOnline: true, sendError: null, canRetryLastSend: false,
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

it('renders only the answer that grows while its words come', () => {
  let reads = 0
  const settled: ChatMessage = { id: 'settled', role: 'ai', timestamp: new Date(0), get content() { reads++; return 'An old answer' } }
  const chat = { ...chatWith(settled), streamingMessageId: 'live', isTyping: true }
  const grow = (content: string): ChatController => ({ ...chat, sendMessage: vi.fn(), handleBreakdownConfirmed: vi.fn(), blockAnswerInteraction: { isOnline: true, isSending: true, atMessageLimit: false, dailyBudgetReached: false, limitReason: '', allowance: 100, send: vi.fn(), close: vi.fn() }, messages: [settled, { id: 'live', role: 'ai', timestamp: new Date(0), content }] })
  const { rerender } = render(screenOf(grow('One')))
  expect(screen.getByText('An old answer')).toBeInTheDocument()
  reads = 0
  for (const words of ['One two', 'One two three', 'One two three four']) rerender(screenOf(grow(words)))
  expect(screen.getByText('One two three four')).toBeInTheDocument()
  expect(reads).toBe(0)
})

const asked: ChatMessage = { id: 'asked', role: 'user', content: 'How was my week?', timestamp: new Date() }
const answer: ChatMessage = { id: 'answer', role: 'ai', content: 'A good week.', timestamp: new Date() }
const LIMIT = 'The messages of this week are over'

function limitedChat(messages: ChatMessage[], state: Partial<ChatController> = {}): ChatController {
  return {
    threadScroll: createChatThreadScroll(), scrollToBottom: vi.fn(), chatContainerRef: createRef<HTMLDivElement>(),
    messages, activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false, atMessageLimit: false,
    sendMessage: vi.fn(), isOnline: true, limitTitle: LIMIT, limitLine: 'They come back on Monday.',
    composerProps: { state: 'idle', words: en.shell.composer, value: '', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions: [] },
    ...state,
  } as unknown as ChatController
}
const limitTitle = () => screen.queryByRole('heading', { name: LIMIT })
const feed = () => screen.getByRole('feed', { hidden: true })

describe('the end of the allowance', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })) })
  afterEach(() => { vi.unstubAllGlobals() })

  it.each([
    { name: 'after the conversation opened', opened: [] as ChatMessage[], streaming: null },
    { name: 'while the conversation opened', opened: [asked, answer], streaming: 'answer' },
  ])('keeps the last answer of the allowance on the screen when it started $name', ({ opened, streaming }) => {
    const { rerender } = render(screenOf(limitedChat(opened, { streamingMessageId: streaming })))
    rerender(screenOf(limitedChat([asked, answer], { atMessageLimit: true })))
    expect(feed()).toBeVisible()
    expect(screen.getByText('A good week.')).toBeInTheDocument()
    expect(limitTitle()).toBeNull()
  })

  it.each([
    { name: 'at the limit from the start', first: { atMessageLimit: true } },
    { name: 'when the allowance loads after it', first: {} },
  ])('shows the limit to a person who opens an older conversation $name', ({ first }) => {
    const { rerender } = render(screenOf(limitedChat([asked, answer], first)))
    rerender(screenOf(limitedChat([asked, answer], { atMessageLimit: true })))
    expect(limitTitle()).not.toBeNull()
    expect(feed()).not.toBeVisible()
  })

  it('shows the limit after a refusal of the daily budget, which has no answer', () => {
    const { rerender } = render(screenOf(limitedChat([])))
    rerender(screenOf(limitedChat([asked], { atMessageLimit: true, dailyBudgetReached: true })))
    expect(limitTitle()).not.toBeNull()
  })

  it('shows an open question alone, without the limit over it', () => {
    const question = makeHeldHabitMessage({ id: 'ask', content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'question', block: questionBlockFixture }] })
    const { container } = render(screenOf(limitedChat([question], { atMessageLimit: true })))
    expect(container.querySelector('[data-ask-stage]')).not.toBeNull()
    expect(limitTitle()).toBeNull()
  })
})

function countedThread(length: number) {
  const drawn = { turns: 0 }
  const messages = Array.from({ length }, (_, index) => Object.defineProperty(
    { id: `turn-${index}`, role: index % 2 ? 'ai' : 'user', content: `Turn ${index}`, timestamp: new Date() } as ChatMessage,
    'proactiveItem', { enumerable: true, get: () => { drawn.turns += 1; return undefined } }))
  return { messages, drawn }
}

describe('the cost of a letter', () => {
  const actions = { handleBreakdownConfirmed: vi.fn(), revisePendingOperationForBubble: vi.fn(), refreshPendingOperationForBubble: vi.fn(), confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn() }
  const thread = { threadScroll: createChatThreadScroll(), chatContainerRef: createRef<HTMLDivElement>() }
  const typed = (messages: ChatMessage[], value: string) => screenOf(limitedChat(messages, {
    ...actions, ...thread, sendMessage: vi.fn(), blockAnswerInteraction: { send: vi.fn() } as unknown as ChatController['blockAnswerInteraction'],
    composerProps: { state: 'idle', words, value, onChangeValue: vi.fn(), onSend: vi.fn(), suggestions: [] } as unknown as ChatController['composerProps'],
  }))

  it.each([{ name: 'short', length: 4 }, { name: 'long', length: 80 }])('draws no turn of a $name conversation again while the person types', ({ length }) => {
    const sizes = [vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get'), vi.spyOn(Element.prototype, 'clientHeight', 'get')].map(size => size.mockReturnValue(600))
    const { messages, drawn } = countedThread(length)
    const { rerender } = render(typed(messages, ''))
    rerender(typed(messages, 'H'))
    expect(screen.getAllByRole('article').length).toBeGreaterThan(1)
    const before = drawn.turns
    expect(before).toBeGreaterThan(0)
    rerender(typed(messages, 'He'))
    rerender(typed(messages, 'Hel'))
    expect(drawn.turns - before).toBe(0)
    sizes.forEach(size => size.mockRestore())
  })
})

it('shows the time of a recording and the lost connection', () => {
  const voice = (state: 'recording' | 'transcribing', offlineReason?: string) => screenOf(limitedChat([], { composerProps: {
    state, words: { ...words, offlineReason }, voiceWords: words.voice, onVoice: vi.fn(), value: '', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions: [],
  } as unknown as ChatController['composerProps'] }))
  const { rerender } = render(voice('recording'))
  expect(screen.getByRole('timer')).toHaveTextContent('00:00')
  rerender(voice('recording', 'You are offline'))
  expect(screen.getByText('You are offline')).toHaveAttribute('role', 'status')
  rerender(voice('transcribing'))
  expect(screen.queryByRole('timer')).not.toBeInTheDocument()
})
