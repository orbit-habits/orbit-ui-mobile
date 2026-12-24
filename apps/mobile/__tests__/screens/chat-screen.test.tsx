import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildComposerChips } from '@orbit/shared/chat'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import { toComposerSuggestions } from '@orbit/shared/contracts/composer'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { Composer } from '@/components/shell/composer'
import { ChatEmptyState } from '@/components/chat/chat-empty-state'
import type { ChatMessage } from '@orbit/shared/types/chat'
import { AstraConversation } from '@/components/chat/conversation'
import { Shell412 } from '@/components/shell/shell-412'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { useChatStore } from '@/stores/chat-store'
import { StyleSheet } from 'react-native'
import { __emitKeyboardEvent, __resetTestHostConfig } from '../../test-mocks/react-native'

const TestRenderer = require('react-test-renderer')

const mocks = vi.hoisted(() => ({
  sendAccessibilityEvent: vi.fn(),
  setAstraConversationOpen: vi.fn(),
  router: { push: vi.fn() },
  composer: {
    threadScroll: null as ReturnType<typeof createChatThreadScroll> | null,
    flatListRef: { current: null },
    messages: [] as ChatMessage[],
    isTyping: false,
    activeSteps: [] as { domain: string; access: string }[],
    canShowFollowUps: false,
    streamingMessageId: null as string | null,
    sendError: null as string | null,
    canRetryLastSend: false,
    retryLastSend: vi.fn(),
    speechError: null as string | null,
    composerProps: {
      words: {
        placeholder: 'shell.composer.placeholder',
        send: 'shell.composer.send',
        actions: 'shell.composer.actions',
        suggestionsLabel: 'shell.composer.suggestionsLabel',
      },
      value: '',
      onChangeValue: vi.fn(),
      onSend: vi.fn(),
      suggestions: [] as { id: string; label: string; onSelect: () => void }[],
      state: 'atLimit',
      limitReason: 'limit reason',
    },
    hasProAccess: false,
    showSuggestions: true,
    sendMessage: vi.fn(),
    scrollToBottom: vi.fn(),
    handleBreakdownConfirmed: vi.fn(),
    confirmAndExecutePendingOperation: vi.fn(),
    prepareStepUpForBubble: vi.fn(),
    verifyStepUpForBubble: vi.fn(),
  },
}))

vi.mock('@/lib/conversation-history', () => ({ conversationHistory: { latest: vi.fn(() => Promise.resolve(false)) } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: { count?: number }) =>
    key === 'chat.trace.steps' ? `${values?.count} steps` : key }),
}))
vi.mock('expo-router', () => ({ useRouter: () => mocks.router }))
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>()
  return {
    ...actual,
    AccessibilityInfo: {
      ...actual.AccessibilityInfo,
      sendAccessibilityEvent: mocks.sendAccessibilityEvent,
      announceForAccessibility: vi.fn(),
    },
    Platform: { ...actual.Platform, OS: 'android' },
    FlatList: React.forwardRef<unknown, {
      data: ChatMessage[]
      renderItem: (entry: { item: ChatMessage }) => React.ReactNode
      ListFooterComponent?: React.ReactNode
    }>((props, _ref) => React.createElement(
      'FlatList',
      props,
      props.data.map((item) => React.createElement(React.Fragment, { key: item.id }, props.renderItem({ item }))),
      props.ListFooterComponent,
    )),
  }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 20, left: 0 }),
}))
vi.mock('@/hooks/use-chat-composer', () => ({ useChatComposer: () => mocks.composer }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/stores/ui-store', () => ({
  useUIStore: Object.assign((selector: (state: { setAstraConversationOpen: typeof mocks.setAstraConversationOpen }) => unknown) =>
    selector({ setAstraConversationOpen: mocks.setAstraConversationOpen }), { getState: () => ({ setAstraConversationOpen: mocks.setAstraConversationOpen }) }),
}))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/hooks/use-habits', () => ({ useHabitDetail: () => ({ data: null }) }))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabitDetail: () => ({ data: null }) }
})
vi.mock('@/components/message-bubble', () => ({
  MessageBubble: (props: Record<string, unknown>) => React.createElement('MessageBubble', props),
}))
vi.mock('@/components/chat/typing-indicator', () => ({ TypingIndicator: () => null }))
vi.mock('@/components/goals/goal-page-overlay', () => ({
  GoalPageOverlay: (props: Record<string, unknown>) => React.createElement('GoalPageOverlay', props),
}))
vi.mock('@/components/habits/habit-detail-drawer', () => ({ HabitDetailDrawer: () => null }))
vi.mock('@/components/ui/offline-unavailable-state', () => ({ OfflineUnavailableState: () => null }))

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  parent: TestNode | null
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

type TestTree = {
  root: TestNode
  update: (element: React.ReactElement) => void
  unmount: () => void
}

const mountedTrees: TestTree[] = []

async function renderScreen() {
  let tree!: TestTree
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(<AstraConversation chat={mocks.composer as never} />)
    await Promise.resolve()
  })
  mountedTrees.push(tree)
  return tree
}

async function renderShellScreen() {
  let tree!: TestTree
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(
      <Shell412
        tabBar={React.createElement('TabBar')}
        conversation={<AstraConversation chat={mocks.composer as never} />}
        conversationLabel="chat.title"
      >
        {React.createElement('DestinationList')}
      </Shell412>,
    )
    await Promise.resolve()
  })
  mountedTrees.push(tree)
  return tree
}

function findByLabel(root: TestNode, label: string): TestNode | undefined {
  return root.findAll((node) => node.props.accessibilityLabel === label)[0]
}

function press(node: TestNode | undefined) {
  if (!node || typeof node.props.onPress !== 'function') {
    throw new Error('Expected a pressable node')
  }
  node.props.onPress()
}

function findByType(root: TestNode, type: string): TestNode | undefined {
  return root.findAll((node) => node.type === (type === 'Composer' ? Composer : type === 'ChatEmptyState' ? ChatEmptyState : type))[0]
}

function nodeText(node: unknown): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join(' ')
  if (typeof node === 'object' && 'props' in node) {
    return nodeText((node as { props: { children?: unknown } }).props.children)
  }
  return ''
}

describe('ChatScreen composer recoveries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetTestHostConfig()
    mocks.composer.sendError = null
    mocks.composer.canRetryLastSend = false
    mocks.composer.messages = []
    mocks.composer.activeSteps = []
    mocks.composer.canShowFollowUps = false
    mocks.composer.showSuggestions = true
    mocks.composer.speechError = null
    mocks.composer.streamingMessageId = null
    mocks.composer.flatListRef.current = null
    mocks.composer.threadScroll = createChatThreadScroll()
    mocks.composer.composerProps.state = 'atLimit'
    mocks.composer.composerProps.suggestions = []
    useChatStore.getState().setContextualSuggestion(null)
  })

  it.each([true, false])('keeps the composer inside Android keyboard avoidance when suggestions are %s', async (showSuggestions) => {
    mocks.composer.showSuggestions = showSuggestions
    const tree = await renderShellScreen()
    const avoidingView = findByType(tree.root, 'KeyboardAvoidingView')

    expect(avoidingView).toBeDefined()
    expect(tree.root.findAll((node) => node.type === 'KeyboardAvoidingView' && node.props.behavior !== undefined)).toHaveLength(1)
    expect(avoidingView?.props.behavior).toBe('height')
    expect(findByType(avoidingView!, 'Composer')).toBeDefined()
    expect(findByType(avoidingView!, 'DestinationList')).toBeDefined()
    expect(findByType(avoidingView!, 'FlatList') === undefined).toBe(showSuggestions)
  })

  it('keeps the mounted conversation at the newest content when the keyboard closes', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => {
      callback(0)
      return 0
    })
    const scrollToEnd = vi.fn()
    const scrollToOffset = vi.fn()
    mocks.composer.flatListRef.current = { scrollToEnd, scrollToOffset } as never
    mocks.composer.showSuggestions = false
    const tree = await renderShellScreen()
    const feed = findByType(tree.root, 'FlatList')
    const composer = findByType(tree.root, 'Composer')

    await TestRenderer.act(async () => {
      ;(feed?.props.onContentSizeChange as (width: number, height: number) => void)(412, 680)
      ;(feed?.props.onScroll as (event: unknown) => void)({ nativeEvent: {
        contentOffset: { x: 0, y: 180 }, contentSize: { width: 412, height: 680 }, layoutMeasurement: { width: 412, height: 500 },
      } })
      ;(composer?.props.onInputFocus as () => void)()
      __emitKeyboardEvent('keyboardDidShow', { endCoordinates: { screenY: 400, height: 400 } })
      ;(feed?.props.onLayout as (event: { nativeEvent: { layout: { height: number } } }) => void)({ nativeEvent: { layout: { height: 500 } } })
      await Promise.resolve()
    })
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false })
    scrollToEnd.mockClear()

    await TestRenderer.act(async () => {
      __emitKeyboardEvent('keyboardDidHide')
      ;(feed?.props.onLayout as (event: { nativeEvent: { layout: { height: number } } }) => void)({ nativeEvent: { layout: { height: 500 } } })
      await Promise.resolve()
    })
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith({ animated: false })
    expect(scrollToOffset).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('keeps the at-limit composer free of rewarded recovery', async () => {
    const tree = await renderScreen()

    expect(findByLabel(tree.root, 'ads.watchForMessages')).toBeUndefined()
  })

  function liveSuggestions(surface: 'today' | 'progress' = 'today') {
    const chips = buildComposerChips({
      surface, status: 'success', habits: [createMockHabit({ title: 'Walking' })],
      totalHabitCount: 1, profile: createMockProfile(),
      contextualSuggestion: useChatStore.getState().contextualSuggestion,
    })
    return toComposerSuggestions(chips.map(chip => ({
      id: chip.id, label: chip.label ?? chip.key,
      onSelect: () => mocks.composer.sendMessage(chip.prompt ?? chip.promptKey ?? chip.key),
    })))
  }

  function renderedChips(root: TestNode) {
    return root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button'
      && mocks.composer.composerProps.suggestions.some(chip => `${chip.label}` === node.props.accessibilityLabel))
  }

  it('renders only live composer chips in a new and populated thread', async () => {
    mocks.composer.composerProps.state = 'idle'
    mocks.composer.composerProps.suggestions = [...liveSuggestions()]
    const tree = await renderScreen()
    const empty = findByType(tree.root, 'ChatEmptyState')!

    expect(empty.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button')).toHaveLength(0)
    const options = tree.root.findAll(node => Array.isArray(node.props.items) && node.props.title === 'common.options')[0]!
    expect((options.props.items as { id: string; label: string }[]).map(item => [item.id, item.label])).toEqual([['browse', 'chat.templates.browse']])
    expect(mocks.composer.composerProps.suggestions.length).toBeGreaterThan(3)
    expect(renderedChips(tree.root).map(node => node.props.accessibilityLabel)).toEqual(
      mocks.composer.composerProps.suggestions.slice(0, 3).map(chip => `${chip.label}`),
    )
    expect(tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === 'shell.composer.suggestionsLabel')).toHaveLength(1)
    mocks.composer.messages = [{ id: 'message-1', role: 'user', content: 'Hello', timestamp: new Date() }]
    mocks.composer.showSuggestions = false
    TestRenderer.act(() => tree.update(<AstraConversation chat={mocks.composer as never} />))
    expect(findByType(tree.root, 'ChatEmptyState')).toBeUndefined()
    expect(renderedChips(tree.root).map(node => node.props.accessibilityLabel)).toEqual(
      mocks.composer.composerProps.suggestions.map(chip => `${chip.label}`),
    )
  })

  it('renders the requested Progress action once in the composer and sends its prompt', async () => {
    useChatStore.getState().setContextualSuggestion({ id: 'progress-create-goal', label: 'Create a goal', prompt: 'Help me make a goal' })
    mocks.composer.composerProps.state = 'idle'
    mocks.composer.composerProps.suggestions = [...liveSuggestions('progress')]
    const tree = await renderScreen()
    const actions = tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === 'Create a goal')

    expect(actions).toHaveLength(1)
    TestRenderer.act(() => press(actions[0]))
    expect(mocks.composer.sendMessage).toHaveBeenCalledWith('Help me make a goal')
  })

  it('renders no suggestion chip anywhere at the daily limit', async () => {
    mocks.composer.composerProps.suggestions = [...liveSuggestions()]
    const tree = await renderScreen()
    const empty = findByType(tree.root, 'ChatEmptyState')!

    expect(empty.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button')).toHaveLength(0)
    const options = tree.root.findAll(node => Array.isArray(node.props.items) && node.props.title === 'common.options')[0]!
    expect((options.props.items as { id: string; label: string }[]).map(item => [item.id, item.label])).toEqual([['browse', 'chat.templates.browse']])
    expect(renderedChips(tree.root)).toHaveLength(0)
    expect(tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLabel === 'shell.composer.suggestionsLabel')).toHaveLength(0)
  })

  it('renders the feed and routes goal and habit actions', async () => {
    mocks.composer.showSuggestions = false
    mocks.composer.streamingMessageId = 'message-1'
    mocks.composer.messages = [{
      id: 'message-1',
      role: 'ai',
      content: 'Choose an action',
      timestamp: new Date('2026-09-02T08:00:00Z'),
    }]
    const tree = await renderScreen()
    const bubble = findByType(tree.root, 'MessageBubble')

    expect(bubble?.props.animateEntry).toBe(false)
    expect(bubble?.props.isStreaming).toBe(true)
    TestRenderer.act(() => {
      const selectAction = bubble?.props.onActionChipClick as ((id: string, type: string) => void)
      selectAction('goal-1', 'CreateGoal')
    })

    const goalDrawer = findByType(tree.root, 'GoalPageOverlay')
    expect(goalDrawer?.props).toMatchObject({ goalId: 'goal-1', open: true })
    TestRenderer.act(() => {
      const closeDrawer = goalDrawer?.props.onClose as (() => void)
      closeDrawer()
    })
    expect(findByType(tree.root, 'GoalPageOverlay')?.props.open).toBe(false)

    TestRenderer.act(() => {
      const selectAction = bubble?.props.onActionChipClick as ((id: string, type: string) => void)
      selectAction('habit-1', 'LogHabit')
    })
    expect(mocks.router.push).toHaveBeenCalledWith({
      pathname: '/habits/[id]',
      params: { id: 'habit-1' },
    })
    expect(mocks.setAstraConversationOpen).toHaveBeenCalledWith(false)

    const feed = findByType(tree.root, 'FlatList')
    expect(feed?.props.accessibilityState).toEqual({ busy: true })
    const scrollToEnd = vi.fn()
    mocks.composer.flatListRef.current = { scrollToEnd } as never
    TestRenderer.act(() => {
      const contentChanged = feed?.props.onContentSizeChange as (() => void)
      contentChanged()
    })
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false })
    TestRenderer.act(() => {
      const contentChanged = feed?.props.onContentSizeChange as (() => void)
      contentChanged()
    })
    expect(mocks.composer.scrollToBottom).toHaveBeenCalledOnce()
  })

  it('collapses two tool steps on the finished message', async () => {
    mocks.composer.showSuggestions = false
    mocks.composer.messages = [{ id: 'answer', role: 'ai', content: 'Done', timestamp: new Date(), toolSteps: [
      { domain: 'habits', access: 'read' }, { domain: 'other', access: 'read' },
    ] }]
    const tree = await renderScreen()
    const disclosure = findByLabel(tree.root, '2 steps')
    expect(disclosure?.props['aria-expanded']).toBe(false)
    TestRenderer.act(() => press(disclosure))
    expect(findByLabel(tree.root, '2 steps')?.props['aria-expanded']).toBe(true)
    expect(tree.root.findAll((node) => node.type === 'Text' && nodeText(node).includes('chat.trace.unknown'))).toHaveLength(1)
  })

  it('shows follow-ups only after the latest AI message and sends their origin', async () => {
    mocks.composer.showSuggestions = false
    mocks.composer.canShowFollowUps = true
    mocks.composer.messages = [
      { id: 'old', role: 'ai', content: 'Old', timestamp: new Date(), followUps: ['Old one', 'Old two'] },
      { id: 'new', role: 'ai', content: 'New', timestamp: new Date(), followUps: ['Check goals', 'Review habits'] },
    ]
    const tree = await renderScreen()
    expect(tree.root.findAll((node) => node.type === 'Text' && nodeText(node).includes('Old one'))).toHaveLength(0)
    const chip = tree.root.findAll((node) => node.props.accessibilityRole === 'button' && nodeText(node).includes('Check goals'))[0]
    TestRenderer.act(() => press(chip))
    expect(mocks.composer.sendMessage).toHaveBeenCalledWith('Check goals', 'followUp')
  })

  it('gives the owning turn a 16 gap before the follow-up group', async () => {
    mocks.composer.showSuggestions = false
    mocks.composer.canShowFollowUps = true
    mocks.composer.messages = [{ id: 'answer', role: 'ai', content: 'Done', timestamp: new Date(),
      followUps: ['Check goals', 'Review habits'] }]
    const tree = await renderScreen()
    const bubble = findByType(tree.root, 'MessageBubble')
    expect(bubble?.parent?.parent?.props.style).toMatchObject({ gap: 16 })
  })

  it.each([false, true])('aligns the tool trace to the message edge when running is %s', async (running) => {
    mocks.composer.showSuggestions = false
    const steps = [{ domain: 'habits', access: 'read' }]
    mocks.composer.activeSteps = running ? steps : []
    mocks.composer.messages = [{ id: 'answer', role: 'ai', content: 'Done', timestamp: new Date(),
      toolSteps: running ? [] : steps }]
    const tree = await renderScreen()
    const trace = running
      ? tree.root.findAll(node => node.type === 'View' && node.props.accessibilityLiveRegion === 'none')[0]
      : findByLabel(tree.root, '1 steps')?.parent?.parent
    expect(trace).toBeDefined()
    expect(trace?.props.style).not.toHaveProperty('paddingHorizontal')
  })

  it('closes from the conversation header', async () => {
    const tree = await renderScreen()
    const close = tree.root.findAll((node) =>
      typeof node.type === 'string' &&
      node.props.accessibilityLabel === 'common.closeConversation',
    )[0]

    TestRenderer.act(() => press(close))

    expect(mocks.setAstraConversationOpen).toHaveBeenCalledWith(false)
  })

  it('moves Android accessibility focus to the conversation header on open', async () => {
    const tree = await renderScreen()
    const title = tree.root.findAll(node => node.props.testID === 'conversation-title' && node.props.__nativeTag !== undefined)[0]!

    expect(mocks.sendAccessibilityEvent).toHaveBeenCalledWith(
      expect.objectContaining({ __nativeTag: title.props.__nativeTag }), 'focus',
    )
  })

  it('keeps the composer inside Android keyboard avoidance with safe-area padding', async () => {
    const composerBottomPadding = 20
    const tree = await renderShellScreen()
    const avoidingView = findByType(tree.root, 'KeyboardAvoidingView')
    const bottom = () => tree.root.findAll(node => node.props.testID === 'shell-bottom')[0]!

    expect(findByType(avoidingView!, 'Composer')).toBeDefined()
    expect(avoidingView?.props.behavior).toBe('height')
    const safeAreaBottom = 20
    expect(StyleSheet.flatten(bottom().props.style)).toMatchObject({ paddingBottom: safeAreaBottom })
    expect(StyleSheet.flatten(bottom().props.style)).not.toHaveProperty('marginBottom')
    await TestRenderer.act(async () => {
      __emitKeyboardEvent('keyboardDidShow', { endCoordinates: { screenY: 400, height: 400 } })
      await Promise.resolve()
    })
    expect(findByType(tree.root, 'KeyboardAvoidingView')).toBeDefined()
    expect(StyleSheet.flatten(bottom().props.style)).toMatchObject({ paddingBottom: 0 })
  })

  afterEach(async () => {
    await TestRenderer.act(async () => {
      while (mountedTrees.length > 0) mountedTrees.pop()?.unmount()
      await Promise.resolve()
    })
  })

  it('consumes hardware Back and unregisters when the conversation closes', async () => {
    const tree = await renderScreen()

    expect(dismissTopOverlay('system-back')).toBe(true)
    expect(mocks.setAstraConversationOpen).toHaveBeenCalledWith(false)

    await TestRenderer.act(async () => {
      tree.unmount()
      mountedTrees.splice(mountedTrees.indexOf(tree), 1)
      await Promise.resolve()
    })
    expect(dismissTopOverlay('system-back')).toBe(false)
  })
})
