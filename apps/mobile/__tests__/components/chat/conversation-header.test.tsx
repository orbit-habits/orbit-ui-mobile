import { __setScrollToImpl, __resetTestHostConfig } from '../../../test-mocks/react-native'
import { createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import { useChatStore } from '@/stores/chat-store'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AstraConversation } from '@/components/chat/conversation'
import { useUIStore } from '@/stores/ui-store'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key === 'chat.title' ? 'Astra' : key, i18n: { language: 'pt-BR' } }),
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: async () => (await import('@orbit/shared/test-support/conversation-fixtures')).makeConversationPage({ turns: [], beforeOrder: null }),
}))

vi.mock('expo-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: () => null,
}))

vi.mock('@/components/chat/chat-empty-state', () => ({
  ChatEmptyState: ({ title }: { title: string }) => React.createElement('ChatEmptyStateStub', { title }),
}))

vi.mock('@/components/chat/proactive-action', () => ({ ProactiveAction: () => null }))

vi.mock('@/components/shell/composer', () => ({
  Composer: () => React.createElement('ComposerStub'),
}))

vi.mock('@/components/message-bubble', () => ({
  MessageBubble: () => React.createElement('MessageBubbleStub'),
}))

vi.mock('@/components/goals/goal-page-overlay', () => ({
  GoalPageOverlay: () => React.createElement('GoalPageOverlayStub'),
}))

const overlayBack = vi.hoisted(() => ({ handler: null as null | (() => void) }))

vi.mock('@/hooks/use-overlay-back', () => ({
  useOverlayBack: (_enabled: boolean, onBack: () => void) => {
    overlayBack.handler = onBack
  },
}))

const TestRenderer = require('react-test-renderer') as typeof import('react-test-renderer')

type ChatController = Parameters<typeof AstraConversation>[0]['chat']

function buildChat(): ChatController {
  return {
    threadScroll: createChatThreadScroll(), flatListRef: { current: null },
    messages: [],
    activeSteps: [],
    canShowFollowUps: false,
    isTyping: false,
    streamingMessageId: null,
    showSuggestions: true,
    sendMessage: vi.fn(),
    scrollToBottom: vi.fn(),
    handleBreakdownConfirmed: vi.fn(),
    revisePendingOperationForBubble: vi.fn(),
    refreshPendingOperationForBubble: vi.fn(),
    confirmAndExecutePendingOperation: vi.fn(),
    prepareStepUpForBubble: vi.fn(),
    verifyStepUpForBubble: vi.fn(),
    sendError: null,
    canRetryLastSend: false,
    retryLastSend: vi.fn(),
    speechError: null,
    composerProps: { suggestions: [] },
  } as unknown as ChatController
}

function render() {
  let tree!: ReturnType<typeof TestRenderer.create>
  void TestRenderer.act(() => {
    tree = TestRenderer.create(<AstraConversation chat={buildChat()} />)
  })
  return tree
}

function hosts(tree: ReturnType<typeof TestRenderer.create>) {
  return tree.root.findAll((node) => typeof node.type === 'string')
}

describe('AstraConversation header (mobile)', () => {
  afterEach(() => {
    useUIStore.getState().setAstraConversationOpen(false)
    overlayBack.handler = null
  })

  it('closes the conversation from the back arrow of the top bar', () => {
    useUIStore.getState().setAstraConversationOpen(true)
    const tree = render()

    const close = hosts(tree).filter(
      (node) => node.props.accessibilityLabel === 'common.closeConversation' && typeof node.props.onPress === 'function',
    )
    expect(close).toHaveLength(1)

    void TestRenderer.act(() => {
      (close[0]!.props.onPress as () => void)()
    })

    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  })

  it('still closes the conversation on the Android back button', () => {
    useUIStore.getState().setAstraConversationOpen(true)
    render()

    void TestRenderer.act(() => {
      overlayBack.handler?.()
    })

    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  })
})

it.each([["I'm back|at midnight", "I'm back|at midnight"], ['How can I help', 'How can|I help']])('draws the title "%s" of the message limit in two lines', (limitTitle, lines) => {
  const chat = { ...buildChat(), isOnline: true, atMessageLimit: true, limitTitle, limitLine: '' }
  let tree!: ReturnType<typeof TestRenderer.create>
  void TestRenderer.act(() => { tree = TestRenderer.create(<AstraConversation chat={chat} />) })
  expect(hosts(tree).find((node) => String(node.type) === 'ChatEmptyStateStub')!.props.title).toBe(lines)
  void TestRenderer.act(() => tree.unmount())
})

it('opens and reopens the proactive message without following a previous streaming thread', () => {
  useChatStore.setState({ messages: [], proactiveOutcomes: {} })
  const item = createMockProactiveItem()
  for (let index = 0; index < 30; index++) useChatStore.getState().addMessage({ id: `old-${index}`, role: 'ai', content: 'Previous reply', timestamp: new Date() })
  useChatStore.getState().openProactiveItem(item)
  const chat = { ...buildChat(), showSuggestions: false, messages: useChatStore.getState().messages, streamingMessageId: 'old-29' }
  const scroll = vi.fn()
  __setScrollToImpl(scroll)
  let tree!: ReturnType<typeof TestRenderer.create>
  void TestRenderer.act(() => { tree = TestRenderer.create(<AstraConversation chat={chat} />) })
  try {
    const list = tree.root.findAll((node) => String(node.type) === 'FlatList')[0]!
    void TestRenderer.act(() => (list.props.onContentSizeChange as () => void)())
    expect(scroll).toHaveBeenCalledWith({ y: 0, animated: false })
    expect(chat.threadScroll.isFollowing()).toBe(false)
    scroll.mockClear()
    void TestRenderer.act(() => { useChatStore.getState().openProactiveItem(item) })
    void TestRenderer.act(() => (list.props.onContentSizeChange as () => void)())
    expect(scroll).toHaveBeenCalledWith({ y: 0, animated: false })
    expect(useChatStore.getState().messages.some((message) => message.id === 'old-29')).toBe(true)
  } finally { void TestRenderer.act(() => tree.update(<></>)); __resetTestHostConfig() }
})

it('opens the summary at the end of an existing thread with its AI disclosure', async () => {
  useChatStore.setState({ messages: [], proactiveEntryId: null })
  useChatStore.getState().addMessage({ id: 'earlier', role: 'user', content: 'Earlier conversation', timestamp: new Date() })
  useChatStore.getState().openDailySummary('2026-08-29', 'First sentence. Full guidance.')
  const chat = { ...buildChat(), messages: useChatStore.getState().messages, showSuggestions: false }
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = TestRenderer.create(<AstraConversation chat={chat} />) })
  expect(chat.threadScroll.isFollowing()).toBe(true)
  expect(hosts(tree).filter((node) => String(node.type) === 'ChatEmptyStateStub')).toHaveLength(0)
  const list = hosts(tree).find((node) => String(node.type) === 'FlatList')!
  const scrollToEnd = vi.spyOn(chat.flatListRef.current!, 'scrollToEnd')
  try {
    await TestRenderer.act(() => (list.props.onLayout as (event: { nativeEvent: { layout: { height: number } } }) => void)({ nativeEvent: { layout: { height: 640 } } }))
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false })
  } finally { scrollToEnd.mockRestore() }
  expect(list.props.ListFooterComponent).toBeTruthy()
  let footer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { footer = TestRenderer.create(list.props.ListFooterComponent as React.ReactElement) })
  const disclosure = hosts(footer).filter((node) => node.props.testID === 'astra-ai-disclosure')
  expect(disclosure).toHaveLength(1)
  expect(disclosure[0]!.props.children).toBe('aiDisclosure.notMedicalAdvice')
})
