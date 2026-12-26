import { createRef, Profiler, useState } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createChatStoreState } from '@orbit/shared/stores'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import type { ChatMessage } from '@orbit/shared/types/chat'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { AstraConversation } from '@/components/chat/conversation'
import { useChatStore } from '@/stores/chat-store'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))

type ChatController = Parameters<typeof AstraConversation>[0]['chat']
const words = { placeholder: 'Ask Orbit', send: 'Send', suggestionsLabel: 'Suggestions' }
let drawn: { turns: number; field: boolean }[] = []

function Conversation() {
  const messages = useChatStore((state) => state.messages)
  const [threadScroll] = useState(createChatThreadScroll)
  const [chatContainerRef] = useState(createRef<HTMLDivElement>)
  const chat = {
    messages, threadScroll, chatContainerRef, scrollToBottom: vi.fn(), activeSteps: [], isTyping: false, isOnline: true,
    showSuggestions: false, isSending: false, streamingMessageId: null, canShowFollowUps: false, trackCardOperation: vi.fn(),
    composerProps: { state: 'idle', value: '', suggestions: [], words, voiceWords: words, onChangeValue: vi.fn(), onSend: vi.fn() },
  } as unknown as ChatController
  return <Profiler id="conversation" onRender={() => { drawn.push({ turns: document.querySelectorAll('article').length, field: document.querySelector('textarea') !== null }) }}>
    <AstraConversation chat={chat} />
  </Profiler>
}

function open(count: number) {
  useChatStore.setState({
    ...createChatStoreState(useChatStore.setState as Parameters<typeof createChatStoreState>[0]),
    conversationLoaded: true,
    messages: Array.from({ length: count }, (_, index): ChatMessage => ({ id: `turn-${index}`, role: index % 2 ? 'ai' : 'user', content: `Words ${index}`, timestamp: new Date(2026, 0, 1), restored: true })),
  })
  render(<QueryClientProvider client={new QueryClient()}><NextIntlClientProvider locale="en" messages={en}><Conversation /></NextIntlClientProvider></QueryClientProvider>)
}

beforeEach(() => { drawn = []; HTMLElement.prototype.scrollTo = vi.fn() })
afterEach(cleanup)

it.each([10, 60])('opens a conversation of %s turns with its field first, and the turns follow in short pieces', (count) => {
  open(count)
  expect(drawn[0]).toEqual({ turns: 0, field: true })
  const steps = drawn.map(({ turns }, index) => turns - (drawn[index - 1]?.turns ?? 0))
  expect(Math.max(...steps)).toBeLessThanOrEqual(4)
  expect(screen.getAllByRole('article').map((turn) => turn.getAttribute('aria-posinset'))).toEqual(Array.from({ length: count }, (_, index) => String(index + 1)))
  expect(HTMLElement.prototype.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'auto' })
})

it('gives the field the focus in the first drawing', () => {
  open(10)
  expect(screen.getByRole('textbox')).toHaveFocus()
})
