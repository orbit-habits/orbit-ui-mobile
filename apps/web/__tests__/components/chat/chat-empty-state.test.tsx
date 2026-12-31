import Link from 'next/link'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

import { createRef } from 'react'
import { buildComposerChips } from '@orbit/shared/chat'
import { toComposerSuggestions, type ComposerProps } from '@orbit/shared/contracts/composer'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { AiConversation } from '@/components/chat/conversation'
import { useChatStore } from '@/stores/chat-store'
import { ChatEmptyState } from '@/components/chat/chat-empty-state'

describe('ChatEmptyState', () => {
  afterEach(() => {
    useChatStore.getState().setContextualSuggestion(null)
    cleanup()
  })

  it('stands the title above Orbit with no disc, no picture and no accent fill', () => {
    const { container } = render(<ChatEmptyState title="Hello" />)

    expect(screen.getByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(container.querySelector('[data-asset="orbit-mascot"], img')).toBeNull()
    for (const element of container.querySelectorAll<HTMLElement>('*')) {
      expect(element.style.background).toBe('')
      expect(element.className.toString()).not.toContain('--primary')
    }
  })

  it('shows one line under the title while Orbit rests, and the ways that the caller gives', () => {
    const { container } = render(<ChatEmptyState title="Out of messages" line="The messages come back at midnight." ways={<Link href="/upgrade">See Pro</Link>} />)
    expect(screen.getByText('The messages come back at midnight.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See Pro' })).toBeInTheDocument()
    expect(container.querySelectorAll('.k-lead')).toHaveLength(1)
  })

  it('shows no line and no ways when the caller gives none', () => {
    const { container } = render(<ChatEmptyState title="What is on your mind?" />)
    expect(container.querySelector('.k-lead')).toBeNull()
    expect(container.querySelector('.cv-ways')).toBeNull()
  })

  it('keeps the empty introduction out of the conversation live log', () => {
    render(<div role="log" aria-live="polite"><ChatEmptyState title="chat.empty.title" /></div>)

    expect(screen.getByText('chat.empty.title').closest('[aria-live]')).toHaveAttribute('aria-live', 'off')
  })

  it('renders the title without an opener prompt or chip', () => {
    render(<ChatEmptyState title="chat.empty.title" />)

    expect(screen.getByText('chat.empty.title')).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  function emptyConversation(state: 'idle' | 'atLimit', progress = false) {
    const sendMessage = vi.fn()
    const chips = buildComposerChips({
      surface: progress ? 'progress' : 'today', status: 'success',
      habits: [createMockHabit({ title: 'Walking' })], totalHabitCount: 1,
      profile: createMockProfile(), contextualSuggestion: useChatStore.getState().contextualSuggestion,
    })
    const suggestions = toComposerSuggestions(chips.map(chip => ({
      id: chip.id, label: chip.label ?? chip.key,
      onSelect: () => sendMessage(chip.prompt ?? chip.promptKey ?? chip.key),
    })))
    const composerProps = {
      words: { placeholder: 'placeholder', send: 'send', clear: 'clear', paste: 'paste', nothingToPaste: 'nothing to paste', actions: 'actions', suggestionsLabel: 'live suggestions' },
      value: '', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions,
      ...(state === 'atLimit' ? { state, limitReason: 'No messages today' } : { state }),
    } satisfies ComposerProps
    const chat = {
      threadScroll: createChatThreadScroll(), scrollToBottom: vi.fn(), chatContainerRef: createRef<HTMLDivElement>(), messages: [], activeSteps: [], showSuggestions: true,
      isTyping: false, streamingMessageId: null, canShowFollowUps: false, sendMessage, composerProps,
    } as unknown as Parameters<typeof AiConversation>[0]['chat']
    render(<AiConversation chat={chat} />)
    return { sendMessage, suggestions }
  }

  it('keeps one live suggestion group above the input in an empty conversation', () => {
    const { suggestions } = emptyConversation('idle')

    expect(screen.queryByRole('feed')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('conversation-thread')).queryAllByRole('button')).toEqual([])
    expect(screen.getByRole('button', { name: 'common.options' })).toBeInTheDocument()
    const strip = screen.getByRole('group', { name: 'live suggestions' })
    expect(screen.getAllByRole('group', { name: 'live suggestions' })).toHaveLength(1)
    expect(within(strip).getAllByRole('button').map(chip => chip.textContent)).toEqual(suggestions.slice(0, 3).map(chip => chip.label))
    expect(within(strip).getAllByRole('button').map(chip => chip.getAttribute('aria-label'))).toEqual(suggestions.slice(0, 3).map(chip => chip.label))
  })

  it('shows the requested Progress action once in the composer and sends its prompt', () => {
    useChatStore.getState().setContextualSuggestion({ id: 'progress-create-goal', label: 'Create a goal', prompt: 'Help me make a goal' })
    const { sendMessage } = emptyConversation('idle', true)

    expect(screen.getAllByRole('button', { name: 'Create a goal' })).toHaveLength(1)
    fireEvent.click(within(screen.getByRole('group', { name: 'live suggestions' })).getByRole('button', { name: 'Create a goal' }))
    expect(sendMessage).toHaveBeenCalledWith('Help me make a goal')
  })

  it('shows no suggestion chip anywhere in an empty conversation at the daily limit', () => {
    const { suggestions } = emptyConversation('atLimit')

    expect(screen.queryByRole('group', { name: 'live suggestions' })).toBeNull()
    expect(screen.queryByRole('feed')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('conversation-thread')).queryAllByRole('button')).toEqual([])
    expect(screen.getByRole('button', { name: 'common.options' })).toBeInTheDocument()
    for (const chip of suggestions) expect(screen.queryByRole('button', { name: chip.label })).toBeNull()
    expect(screen.getByText('No messages today')).toBeInTheDocument()
  })
})
