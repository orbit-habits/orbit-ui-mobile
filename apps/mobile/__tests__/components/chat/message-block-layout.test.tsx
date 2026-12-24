import { makeAstraPlan } from '@orbit/shared/test-support/astra-plan-fixtures'
import { useChatStore } from '@/stores/chat-store'
import { chatMessageSchema } from '@orbit/shared/types/chat'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import React from 'react'
import { FlatList, Text, View, type FlatListProps } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { SCREEN_MARGIN } from '@orbit/shared/theme'
import type { ChatMessage } from '@orbit/shared/types/chat'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { makeProactiveBlockItem, proactiveBlockCases, chatBlockLayoutCases, makeChatBlockLayoutMessage, chatPartsLayoutCases, makeChatPartsLayoutMessage } from '@orbit/shared/test-support/chat-block-layout'
import { MessageBubble } from '@/components/message-bubble'
import { AstraConversation } from '@/components/chat/conversation'
import { BlockFrame } from '@/components/chat/block-frame'
import { Markdown } from '@/components/ui/markdown'
import { i18n } from '@/lib/i18n'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'

vi.unmock('react-i18next')
vi.mock('@/lib/conversation-history', () => ({ conversationHistory: { latest: vi.fn(() => Promise.resolve(false)) } }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('expo-clipboard', () => ({ }))
vi.mock('@/hooks/use-habits', () => ({
  useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }),
  useHabits: () => ({ data: { habitsById: new Map() } }), useLogHabit: () => ({ mutate: vi.fn() }),
  useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }),
  useHabits: () => ({ data: { habitsById: new Map() } }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: vi.fn() }) }
})

vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})
vi.mock('@/hooks/use-notifications', () => ({ useMarkNotificationRead: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { hasProAccess: true, uses24HourClock: false } }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value, displayClock: (value: string) => value }) }))
vi.mock('@/hooks/use-resolve-clarification', () => ({ useResolveClarification: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/components/ui/markdown', () => ({ Markdown: ({ children }: { children: string }) => <Text style={{ fontSize: 16, lineHeight: 24 }}>{children}</Text> }))
vi.mock('@/components/shell/composer', () => ({ Composer: () => null }))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: () => null }))

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
type ChatController = Parameters<typeof AstraConversation>[0]['chat']
const cases = [390, 412, 480, 600, 840, 1100, 1280, 1352].flatMap(width => ['en', 'pt-BR'].flatMap(locale =>
  chatBlockLayoutCases.flatMap(scenario => [true, false].map(prose => ({ width, locale, scenario, prose, kind: scenario.kind })))))

afterEach(async () => {
  __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
  await i18n.changeLanguage('en')
})

it.each(['en', 'pt-BR'])('renders one native plan during streaming and preserves single-tool traces in %s', async locale => {
  await i18n.changeLanguage(locale)
  const plan = makeAstraPlan(locale)
  const message = makeHeldHabitMessage({ id: 'planned', content: '', pendingOperations: [], plan, toolSteps: [{ domain: 'habits', access: 'read' }] })
  const chat = {
    threadScroll: createChatThreadScroll(), flatListRef: { current: null }, messages: [message],
    activeSteps: [{ domain: 'habits', access: 'read' }], showSuggestions: false, isTyping: false, streamingMessageId: message.id, canShowFollowUps: false,
    confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(),
    scrollToBottom: vi.fn(), composerProps: { suggestions: [] },
  } as unknown as ChatController
  let conversation!: ReturnType<typeof renderer.create>
  let feed!: ReturnType<typeof renderer.create>
  await renderer.act(() => { conversation = renderer.create(<AstraConversation chat={chat} />) })
  try {
    const list = conversation.root.findAll(node => node.type === FlatList)[0]!.props as unknown as FlatListProps<ChatMessage>
    const item = list.renderItem!({ item: message, index: 0, separators: { highlight: vi.fn(), unhighlight: vi.fn(), updateProps: vi.fn() } })
    await renderer.act(() => { feed = renderer.create(<View>{item}{list.ListFooterComponent as React.ReactElement}</View>) })
    const hosts = feed.root.findAll(node => typeof node.type === 'string')
    expect(hosts.filter(node => node.props.testID === `astra-plan-${plan.id}`)).toHaveLength(1)
    expect(hosts.filter(node => typeof node.props.testID === 'string' && node.props.testID.startsWith('thinking-trace-'))).toHaveLength(0)
    expect(hosts.filter(node => node.props.testID === 'astra-pending')).toHaveLength(0)
    await renderer.act(() => feed.unmount())
    chat.messages = [{ ...message, plan: undefined }]
    chat.streamingMessageId = null
    chat.activeSteps = []
    await renderer.act(() => conversation.update(<AstraConversation chat={chat} />))
    const completedList = conversation.root.findAll(node => node.type === FlatList)[0]!.props as unknown as FlatListProps<ChatMessage>
    await renderer.act(() => { feed = renderer.create(<>{completedList.renderItem!({ item: chat.messages[0]!, index: 0, separators: { highlight: vi.fn(), unhighlight: vi.fn(), updateProps: vi.fn() } })}</>) })
    expect(feed.root.findAll(node => typeof node.type === 'string' && node.props.testID === 'thinking-trace-completed')).toHaveLength(1)
  } finally { await renderer.act(() => { feed.unmount(); conversation.unmount() }) }
})

it.each([412, 1352])('aligns Android first Astra avatars and continuation blocks at %s', async width => {
  __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
  const contentWidth = Math.min(width, 740)
  const contentLeft = (width - contentWidth) / 2 + SCREEN_MARGIN.phone
  const messages = [
    makeHeldHabitMessage({ id: 'first', content: 'First paragraph.\n\nSecond paragraph.', pendingOperations: [] }),
    makeChatBlockLayoutMessage(chatBlockLayoutCases[0]!, false),
    makeHeldHabitMessage({ id: 'person', role: 'user', content: 'My reply.', pendingOperations: [] }),
    makeChatBlockLayoutMessage(chatBlockLayoutCases[0]!, false, 'next-turn'),
    makeHeldHabitMessage({ id: 'continuation', content: 'Another reply.', pendingOperations: [] }),
  ]
  const chat = {
    threadScroll: createChatThreadScroll(), flatListRef: { current: null }, messages,
    activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
    confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(),
    scrollToBottom: vi.fn(), composerProps: { suggestions: [] },
  } as unknown as ChatController
  let conversation!: GeometryTree
  let feed!: GeometryTree
  await renderer.act(() => { conversation = renderer.create(<AstraConversation chat={chat} />) })
  try {
    const list = conversation.root.findAll(node => node.type === FlatList)[0]!.props as unknown as FlatListProps<ChatMessage>
    const items = Array.from(list.data!)
    await renderer.act(() => { feed = renderer.create(<View><View style={list.contentContainerStyle}>
      {items.map((item, index) => <View key={item.id} testID={`turn-${index}`}>
        {list.renderItem!({ item, index, separators: { highlight: vi.fn(), unhighlight: vi.fn(), updateProps: vi.fn() } })}
      </View>)}
    </View></View>) })
    const turns = items.map((_, index) => feed.root.findAll(node => typeof node.type === 'string' && node.props.testID === `turn-${index}`)[0]!)
    expect(turns.map(turn => turn.findAll(node => typeof node.type === 'string' && node.props.testID === 'astra-avatar').length)).toEqual([0, 0, 0, 0, 0])
    expect(turns.map(turn => turn.findAll(node => typeof node.type === 'string' && node.props.testID === 'pending-band').length)).toEqual([0, 2, 0, 2, 0])
    let proseIndex = 0
    let blockIndex = 0
    const geometry = measureSafeArea(feed.toJSON(), host => {
      if (host.props.testID?.startsWith('turn-')) return host.props.testID
      if (host.props.testID === 'message-prose') return `prose-${proseIndex++}`
      if (host.props.testID === 'pending-band') return `block-${blockIndex++}`
    }, { width, height: 30000 })
    for (const key of ['prose-0', 'prose-2']) expect(geometry.get(key)!.left).toBe(contentLeft)
    for (const key of ['block-0', 'block-1', 'block-2', 'block-3']) expect(geometry.get(key)!.left).toBe(contentLeft)
    expect(geometry.get('block-0')!.width).toBe(contentWidth - SCREEN_MARGIN.phone * 2)
  } finally {
    await renderer.act(() => { feed.unmount(); conversation.unmount() })
  }
})

it.each([412, 1352].flatMap(width => ['empty', 'user', 'ai'].map(previous => ({ width, previous }))))(
  'aligns Android activeSteps with the completed trace at $width after $previous', async ({ width, previous }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    const messages = previous === 'empty' ? [] : [makeHeldHabitMessage({
      id: 'previous', role: previous === 'user' ? 'user' : 'ai', content: 'Previous message.', pendingOperations: [],
    })]
    const steps = [{ domain: 'habits', access: 'read' }]
    const chat = {
      threadScroll: createChatThreadScroll(), flatListRef: { current: null }, messages,
      activeSteps: steps, showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
      scrollToBottom: vi.fn(), composerProps: { suggestions: [] },
    } as unknown as ChatController
    let conversation!: GeometryTree
    let feed!: GeometryTree
    await renderer.act(() => { conversation = renderer.create(<AstraConversation chat={chat} />) })
    const renderFeed = () => {
      const list = conversation.root.findAll(node => node.type === FlatList)[0]!.props as unknown as FlatListProps<ChatMessage>
      return <View><View style={list.contentContainerStyle}>
        {Array.from(list.data!).map((item, index) => <React.Fragment key={item.id}>
          {list.renderItem!({ item, index, separators: { highlight: vi.fn(), unhighlight: vi.fn(), updateProps: vi.fn() } })}
        </React.Fragment>)}
        {list.ListFooterComponent as React.ReactElement}
      </View></View>
    }
    try {
      await renderer.act(() => { feed = renderer.create(renderFeed()) })
      const measure = () => measureSafeArea(feed.toJSON(), host => {
        if (host.props.testID?.startsWith('thinking-trace-')) return host.props.testID
        if (host.props.testID === 'message-prose') return host.props.testID
      }, { width, height: 30000 })
      const running = measure().get('thinking-trace-running')!
      await renderer.act(() => { conversation.update(<AstraConversation chat={{ ...chat, activeSteps: [], messages: [
        ...messages, makeHeldHabitMessage({ id: 'completed', content: 'Completed reply.', toolSteps: steps, pendingOperations: [] }),
      ] }} />) })
      await renderer.act(() => { feed.update(renderFeed()) })
      const completed = measure()
      expect(running.left).toBe((width - Math.min(width, 740)) / 2 + SCREEN_MARGIN.phone)
      expect(running.left).toBe(completed.get('thinking-trace-completed')!.left)
      expect(running.left).toBe(completed.get('message-prose')!.left)
      expect(feed.root.findAll(node => typeof node.type === 'string' && node.props.testID === 'astra-avatar')).toHaveLength(0)
    } finally { await renderer.act(() => { feed.unmount(); conversation.unmount() }) }
  },
)

it.each(cases)('spaces Android $kind at $width in $locale with prose=$prose', async ({ width, locale, scenario, prose }) => {
  __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
  const contentWidth = Math.min(width, 740)
  const contentLeft = (width - contentWidth) / 2 + SCREEN_MARGIN.phone
  await i18n.changeLanguage(locale)
  const chat = {
    threadScroll: createChatThreadScroll(), flatListRef: { current: null },
    messages: [makeHeldHabitMessage({ id: 'previous', content: 'Review the routine.', pendingOperations: [] }), makeChatBlockLayoutMessage(scenario, prose),
      makeHeldHabitMessage({ id: 'person', role: 'user', content: 'no que posso melhorar minha rotina', pendingOperations: [] })],
    activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
    scrollToBottom: vi.fn(), sendMessage: vi.fn(), composerProps: { suggestions: [] },
    confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(),
  } as unknown as ChatController
  let conversation!: GeometryTree
  let feed!: GeometryTree
  await renderer.act(() => { conversation = renderer.create(<AstraConversation chat={chat} />) })
  try {
    const list = conversation.root.findAll(node => node.type === FlatList)[0]!.props as unknown as FlatListProps<ChatMessage>
    await renderer.act(() => { feed = renderer.create(<View><View style={list.contentContainerStyle}>
      {Array.from(list.data!).map((item, index) => <React.Fragment key={item.id}>
        {list.renderItem!({ item, index, separators: { highlight: vi.fn(), unhighlight: vi.fn(), updateProps: vi.fn() } })}
      </React.Fragment>)}
    </View></View>) })
    let frameIndex = 0
    let proseIndex = 0
    const geometry = measureSafeArea(feed.toJSON(), host => {
      if (host.props.testID && /^(block-frame-(resting|preview|partiallyFailed|confirm|stale|done|executing)|pending-band$|operation-outcome-done$)/.test(host.props.testID)) return `block-${frameIndex++}`
      if (host.props.testID === 'message-prose') return `prose-${proseIndex++}`
    }, { width, height: 30000 })
    expect(frameIndex).toBe(scenario.count)
    const previousProse = geometry.get('prose-0')!
    const currentProse = prose ? geometry.get('prose-1')! : previousProse
    const nextProse = geometry.get(`prose-${prose ? 2 : 1}`)!
    expect(geometry.get('block-0')!.top - currentProse.bottom).toBeCloseTo(16, 1)
    for (let index = 0; index < scenario.count; index++) {
      const block = geometry.get(`block-${index}`)!
      expect(nextProse.top - block.bottom).toBeGreaterThanOrEqual(16)
      expect(block.left).toBeCloseTo(contentLeft, 1)
      expect(block.width).toBeCloseTo(contentWidth - SCREEN_MARGIN.phone * 2, 1)
      if (index > 0) expect(block.top - geometry.get(`block-${index - 1}`)!.bottom).toBeCloseTo(16, 1)
    }
  } finally {
    await renderer.act(() => { feed.unmount(); conversation.unmount() })
  }
})


it.each(chatPartsLayoutCases)('renders $kind parts in server order on Android', async scenario => {
  const message = makeChatPartsLayoutMessage(scenario)
  let tree!: GeometryTree
  await renderer.act(() => { tree = renderer.create(<MessageBubble message={{ ...message, parts: undefined }} isStreaming />) })
  try {
    expect(tree.root.findAll(node => node.type === BlockFrame)).toHaveLength(0)
    expect(tree.root.findAll(node => node.type === Markdown)).toHaveLength(1)
    await renderer.act(() => { tree.update(<MessageBubble message={message} />) })
    const parts = tree.root.findAll(node => node.type === BlockFrame || (node.type === View && node.props.testID === 'message-prose'))
    expect(parts.map(part => part.type === BlockFrame ? part.props.title === i18n.t('chat.habitList.title') ? 'habitList' : 'metrics' : 'text')).toEqual(scenario.order)
    const prose = parts.filter(part => part.type !== BlockFrame).map(part => part.findAll(node => node.type === Markdown)[0]!.props.children)
    expect(prose).toEqual(scenario.kind === 'all skipped'
      ? [message.content] : ['Here is what is left today.', 'And your week so far:'])
  } finally { await renderer.act(() => { tree.unmount() }) }
})

vi.mock('@/hooks/use-goals', () => ({ useGoals: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-recap', () => ({ useProgressRecap: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-gamification', () => ({ useStreakFreeze: () => ({ streakInfo: null, streakQuery: { isPending: false, isError: false, isRefetchError: false } }) }))
vi.mock('@/hooks/use-calendars', () => ({ useCalendars: () => ({ data: [] }) }))
vi.mock('@/hooks/use-calendar-events', () => ({ useCalendarEvents: () => ({ isPending: false, isError: false, isRefetchError: false }) }))

it.each(proactiveBlockCases.flatMap(scenario => ['en', 'pt-BR'].map(locale => ({ ...scenario, locale }))))(
  'renders the proactive $trigger block once on Android in $locale without legacy prose', async scenario => {
    await i18n.changeLanguage(scenario.locale)
    const item = makeProactiveBlockItem(scenario)
    useChatStore.setState({ messages: [], proactiveOutcomes: {} })
    useChatStore.getState().openProactiveItem(item)
    const message = chatMessageSchema.parse(useChatStore.getState().messages[0])
    let tree!: GeometryTree
    await renderer.act(() => { tree = renderer.create(<MessageBubble message={message} />) })
    try {
      expect(tree.root.findAll(node => node.type === BlockFrame)).toHaveLength(1)
      expect(tree.root.findAll(node => node.type === View && node.props.testID === 'message-prose')).toHaveLength(0)
      expect(JSON.stringify(tree.toJSON())).not.toContain(item.text)
    } finally { await renderer.act(() => { tree.unmount() }) }
  },
)
