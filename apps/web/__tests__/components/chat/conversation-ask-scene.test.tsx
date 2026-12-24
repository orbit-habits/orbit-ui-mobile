import { createChatThreadScroll } from '@orbit/shared/hooks'
import { createRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { makeHeldHabitMessage, questionBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import { AstraConversation } from '@/components/chat/conversation'

vi.mock('@/components/kit/scene-slot', () => ({
  SceneSlot: ({ scene }: { scene?: { act: string } }) => <span data-testid="scene" data-act={scene?.act} />,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-conversation-history', () => ({
  useConversationHistory: () => ({ failed: null, confirmationOpen: false, requestDelete: vi.fn(), cancelDelete: vi.fn(), confirmDelete: vi.fn(), loadEarlier: vi.fn(), retry: vi.fn() }),
}))
vi.mock('@/components/shell/composer', () => ({ Composer: () => <div data-testid="pinned-composer" /> }))

type ChatController = Parameters<typeof AstraConversation>[0]['chat']

function chatWith(question: typeof questionBlockFixture): ChatController {
  const message = makeHeldHabitMessage({ id: 'ask', content: '', pendingOperations: [], parts: [{ type: 'block', kind: 'question', block: question }] })
  return {
    threadScroll: createChatThreadScroll(), scrollToBottom: vi.fn(), chatContainerRef: createRef<HTMLDivElement>(),
    messages: [message],
    activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
    sendMessage: vi.fn(), isOnline: true, sendError: null, canRetryLastSend: false,
    confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(),
    composerProps: { suggestions: [] },
  } as unknown as ChatController
}

const screenOf = (chat: ChatController) => <NextIntlClientProvider locale="en" messages={en}><div style={{ height: 915, width: 740 }}><AstraConversation chat={chat} /></div></NextIntlClientProvider>
const act = () => screen.getByTestId('scene').dataset.act

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: 1352 >= Number(query.match(/min-width: (\d+)px/)?.[1] ?? Infinity), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('puts Orbit over an open question in a wide window, and back on the desk when the question closes', () => {
  const open = chatWith(questionBlockFixture)
  const { container, rerender } = render(screenOf(open))
  expect(container.querySelector('[data-ask-slot] [data-ask-stage]')).not.toBeNull()
  expect(act()).toBe('hello')

  rerender(screenOf(chatWith({ ...questionBlockFixture, closedAtUtc: '2026-01-01T00:00:00Z' } as typeof questionBlockFixture)))
  expect(container.querySelector('[data-ask-stage]')).toBeNull()
  expect(act()).toBe('perch')
})
