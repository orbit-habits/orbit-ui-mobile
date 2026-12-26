import { createChatThreadScroll } from '@orbit/shared/hooks'
import React from 'react'
import { act } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { FlatList, type FlatListProps, type View } from 'react-native'
import { habitListCardFixture } from '@orbit/shared/test-support/chat-fixtures'
import type { ChatMessage } from '@orbit/shared/types/chat'
import type { BlockAnswerRequest, MessageBubbleProps } from '@orbit/shared/chat'
import { AstraConversation } from '@/components/chat/conversation'
import { usePendingOperationExecution } from '@/hooks/use-pending-operation-execution'
import { renderedText } from '../../support/react-test-renderer'

vi.mock('@/lib/conversation-history', () => ({ conversationHistory: { latest: vi.fn(() => Promise.resolve(false)) } }))
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'pt-BR' } }),
}))
const api = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ apiClient: api.request }))

vi.mock('expo-router', () => { const router = { push: vi.fn() }; return { useRouter: () => router, Link: () => null } })
vi.mock('@/components/shell/composer', () => ({ Composer: () => null }))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: () => null }))
vi.mock('@/components/message-bubble', () => ({
  MessageBubble: (props: MessageBubbleProps) => React.createElement('MessageBubbleStub', props),
}))
vi.mock('react-native', async (importOriginal) => {
  const original = await importOriginal<typeof import('react-native')>()
  return {
    ...original,
    FlatList: React.forwardRef<View, FlatListProps<ChatMessage>>((props, ref) => (
      <original.View ref={ref} {...props}>
        {Array.from(props.data ?? []).map((item, index) => <React.Fragment key={item.id}>
          {props.renderItem?.({ item, index, separators: {
            highlight: () => {}, unhighlight: () => {}, updateProps: () => {},
          } })}
        </React.Fragment>)}
      </original.View>
    )),
  }
})

type ChatController = Parameters<typeof AstraConversation>[0]['chat']
function buildChat(): ChatController {
  return {
    threadScroll: createChatThreadScroll(), flatListRef: { current: null }, messages: [], activeSteps: [], canShowFollowUps: false,
    isTyping: false, streamingMessageId: null, showSuggestions: false,
    sendMessage: vi.fn(), handleBreakdownConfirmed: vi.fn(), blockAnswerInteraction: { isOnline: true, isSending: false, atMessageLimit: false, dailyBudgetReached: false, limitReason: '', allowance: 100, send: vi.fn(), close: vi.fn() }, scrollToBottom: vi.fn(),
    confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(),
    verifyStepUpForBubble: vi.fn(), composerProps: { suggestions: [] },
  } as unknown as ChatController
}
interface TestNode {
  type: unknown
  props: Record<string, unknown>
  parent: TestNode | null
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
}
interface TestTree {
  root: TestNode
  update(element: React.ReactElement): void
  unmount(): void
}
const { create }: { create(element: React.ReactElement): TestTree } = require('react-test-renderer')
let tree: TestTree
function list() {
  return tree.root.findAll(node => node.type === FlatList)[0]!
}
function mount(chat: ChatController) {
  void act(() => { tree = create(<AstraConversation chat={chat} />) })
}
function update(chat: ChatController) {
  void act(() => { tree.update(<AstraConversation chat={chat} />) })
}
function politeRegions() {
  return tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityLiveRegion === 'polite' && node.props.testID === 'astra-turn-announcement')
}
afterEach(() => { void act(() => tree.unmount()) })

it('announces work once across pending, text and tool phases in one stable polite region', async () => {
  const chat = buildChat()
  mount(chat)
  const progress = () => tree.root.findAll(node => typeof node.type === 'string' && node.props.testID === 'astra-working-announcement')[0]!
  const region = progress()
  expect(renderedText(region.props.children)).toBe('')
  chat.isTyping = true
  await act(async () => { tree.update(<AstraConversation chat={chat} />); await Promise.resolve() })
  expect(progress()).toBe(region)
  expect(renderedText(region.props.children)).toBe('chat.trace.working')
  chat.isTyping = false
  chat.streamingMessageId = 'reply'
  update(chat)
  chat.activeSteps = [{ domain: 'habits', access: 'read' }]
  update(chat)
  expect(progress()).toBe(region)
  expect(renderedText(region.props.children)).toBe('chat.trace.working')
  chat.streamingMessageId = null
  chat.activeSteps = []
  await act(async () => { tree.update(<AstraConversation chat={chat} />); await Promise.resolve() })
  expect(renderedText(region.props.children)).toBe('')
})

it('keeps the list silent and busy while a turn or tool batch arrives', () => {
  const chat = buildChat()
  mount(chat)
  expect(list().props).not.toHaveProperty('accessibilityLiveRegion')
  expect(list().props.accessibilityState).toEqual({ busy: false })
  chat.isTyping = true
  update(chat)
  expect(list().props.accessibilityState).toEqual({ busy: true })
  chat.isTyping = false
  chat.streamingMessageId = 'reply'
  update(chat)
  expect(list().props.accessibilityState).toEqual({ busy: true })
  chat.streamingMessageId = null
  chat.activeSteps = [{ domain: 'habits', access: 'write' }]
  update(chat)
  expect(list().props.accessibilityState).toEqual({ busy: true })
  chat.activeSteps = []
  update(chat)
  expect(list().props.accessibilityState).toEqual({ busy: false })
})

it('keeps the turn region empty through streaming and reads completed prose once', async () => {
  const chat = buildChat()
  chat.messages = [{ id: 'history', role: 'ai', content: 'History', timestamp: new Date() }]
  mount(chat)
  chat.messages = [...chat.messages, { id: 'reply', role: 'ai', content: '', timestamp: new Date() }]
  chat.streamingMessageId = 'reply'
  update(chat)
  const region = politeRegions().at(-1)!
  expect(region).toBeDefined()
  expect(renderedText(region.props.children)).toBe('')
  chat.messages[1] = { ...chat.messages[1]!, content: 'Partial' }
  update(chat)
  expect(renderedText(region.props.children)).toBe('')
  chat.messages[1] = { ...chat.messages[1], content: 'Completed reply' }
  chat.streamingMessageId = null
  await act(async () => { tree.update(<AstraConversation chat={chat} />); await Promise.resolve() })
  expect(politeRegions().filter(node => renderedText(node.props.children) === 'Completed reply')).toHaveLength(1)
  let turn = region.parent
  while (turn && turn.findAll(node => node.type === 'MessageBubbleStub').length === 0) turn = turn.parent
  expect(turn?.findAll(node => node.type === 'MessageBubbleStub')).toHaveLength(1)
  for (let ancestor = region.parent; ancestor; ancestor = ancestor.parent) {
    if (typeof ancestor.type === 'string') expect(ancestor.props.accessibilityLiveRegion).not.toBe('polite')
  }
  expect(renderedText(politeRegions()[0]!.props.children)).toBe('')
  chat.messages[1] = { ...chat.messages[1], content: 'Edited reply' }
  update(chat)
  expect(renderedText(region.props.children)).toBe('Completed reply')
})

it('mounts final-only replies with an empty region before announcing', async () => {
  const chat = buildChat()
  mount(chat)
  chat.messages = [{ id: 'reply', role: 'ai', content: 'Final only', timestamp: new Date() }]
  update(chat)
  expect(politeRegions()).toHaveLength(1)
  expect(renderedText(politeRegions()[0]!.props.children)).toBe('')
  await act(async () => { await Promise.resolve() })
  expect(renderedText(politeRegions()[0]!.props.children)).toBe('Final only')
})

const onExecuted = () => Promise.resolve()
function BatchConversation({ open = true }: { open?: boolean }) {
  const operations = usePendingOperationExecution({ handleExecutedOperation: onExecuted })
  const chat = buildChat()
  chat.messages = [{ id: 'preview', role: 'ai', content: 'Preview', timestamp: new Date() }]
  return open ? <AstraConversation chat={{ ...chat, ...operations }} /> : null
}

const batchCallbacks = ['onPendingOperationConfirmExecute', 'onPendingOperationPrepareStepUp', 'onPendingOperationVerifyStepUp'] as const
function startBatch(callback: typeof batchCallbacks[number]) {
  const bubble = tree.root.findAll(node => node.type === 'MessageBubbleStub')[0]!
  return (bubble.props[callback] as (...args: string[]) => Promise<unknown>)('operation', 'challenge', '123456', 'token')
}

it.each(batchCallbacks)('keeps the list busy through %s and clears it after failure', async (callback) => {
  let fail!: (error: Error) => void
  api.request.mockReset().mockReturnValue(new Promise((_, reject) => { fail = reject }))
  void act(() => { tree = create(<BatchConversation />) })
  let execution!: Promise<unknown>
  void act(() => { execution = startBatch(callback) })
  expect(list().props.accessibilityState).toEqual({ busy: true })
  await act(async () => { await vi.waitFor(() => expect(api.request).toHaveBeenCalledOnce()) })
  await act(async () => { fail(new Error('Failed')); await execution })
  expect(list().props.accessibilityState).toEqual({ busy: false })
})

it.each(batchCallbacks)('keeps a reopened conversation busy during %s', async (callback) => {
  let fail!: (error: Error) => void
  api.request.mockReset().mockReturnValue(new Promise((_, reject) => { fail = reject }))
  void act(() => { tree = create(<BatchConversation />) })
  let execution!: Promise<unknown>
  void act(() => { execution = startBatch(callback) })
  await act(async () => { await vi.waitFor(() => expect(api.request).toHaveBeenCalledOnce()) })
  void act(() => { tree.update(<BatchConversation open={false} />) })
  void act(() => { tree.update(<BatchConversation />) })
  expect(list().props.accessibilityState).toEqual({ busy: true })
  await act(async () => { fail(new Error('Failed')); await execution })
  expect(list().props.accessibilityState).toEqual({ busy: false })
})


it('does not repeat a completed reply when its row remounts', async () => {
  const chat = buildChat()
  mount(chat)
  const reply: ChatMessage = { id: 'reply', role: 'ai', content: 'Final only', timestamp: new Date() }
  chat.messages = [reply]
  await act(async () => { tree.update(<AstraConversation chat={chat} />); await Promise.resolve() })
  expect(renderedText(politeRegions()[0]!.props.children)).toBe('Final only')
  chat.messages = []
  update(chat)
  chat.messages = [reply]
  await act(async () => { tree.update(<AstraConversation chat={chat} />); await Promise.resolve() })
  expect(renderedText(politeRegions()[0]!.props.children)).toBe('')
})

it('announces a reply already streaming when the conversation mounts', async () => {
  const chat = buildChat()
  chat.messages = [{ id: 'reply', role: 'ai', content: 'Partial', timestamp: new Date() }]
  chat.streamingMessageId = 'reply'
  mount(chat)
  expect(renderedText(politeRegions()[0]!.props.children)).toBe('')
  chat.messages[0] = { ...chat.messages[0]!, content: 'Completed reply' }
  chat.streamingMessageId = null
  await act(async () => { tree.update(<AstraConversation chat={chat} />); await Promise.resolve() })
  expect(renderedText(politeRegions()[0]!.props.children)).toBe('Completed reply')
})

it('announces block-only completion once and keeps the completed trace after the answer', async () => {
  const chat = buildChat()
  mount(chat)
  chat.messages = [{ id: 'block-answer', role: 'ai', content: '', timestamp: new Date(),
    parts: [{ type: 'block', kind: 'habitList', block: habitListCardFixture }], toolSteps: [{ domain: 'habits', access: 'read' }] }]
  await act(async () => { tree.update(<AstraConversation chat={chat} />); await Promise.resolve() })
  expect(politeRegions().filter(node => renderedText(node.props.children) === 'chat.replyReady')).toHaveLength(1)
  const answer = tree.root.findAll(node => node.type === 'MessageBubbleStub')[0]!
  let content = answer.parent
  while (content && !content.findAll(node => node.props.testID === 'thinking-trace-completed').length) content = content.parent
  const order = content!.findAll(node => node.type === 'MessageBubbleStub' || (typeof node.type === 'string' && node.props.testID === 'thinking-trace-completed'))
  expect(order.map(node => node.type === 'MessageBubbleStub' ? 'answer' : 'trace')).toEqual(['answer', 'trace'])
  await act(async () => { tree.update(<AstraConversation chat={chat} />); await Promise.resolve() })
  expect(politeRegions().filter(node => renderedText(node.props.children) === 'chat.replyReady')).toHaveLength(1)
})

it('renders only the answer that grows while its words come', () => {
  let reads = 0
  const settled: ChatMessage = { id: 'settled', role: 'ai', timestamp: new Date(0), get content() { reads++; return 'An old answer' } }
  const idle = buildChat()
  const chat = { ...idle, streamingMessageId: 'live', blockAnswerInteraction: { ...idle.blockAnswerInteraction, isSending: true } }
  const grow = (content: string) => { chat.messages = [settled, { id: 'live', role: 'ai', timestamp: new Date(0), content }] }
  grow('One')
  mount(chat)
  reads = 0
  for (const words of ['One two', 'One two three', 'One two three four']) { grow(words); update({ ...chat, sendMessage: vi.fn(), handleBreakdownConfirmed: vi.fn(), blockAnswerInteraction: { isOnline: true, isSending: true, atMessageLimit: false, dailyBudgetReached: false, limitReason: '', allowance: 100, send: vi.fn(), close: vi.fn() } }) }
  const turns = tree.root.findAll(node => node.type === 'MessageBubbleStub')
  expect((turns.at(-1)!.props.message as ChatMessage).content).toBe('One two three four')
  expect(reads).toBe(0)
  const newest = { ...chat, sendMessage: vi.fn(), blockAnswerInteraction: { ...chat.blockAnswerInteraction, send: vi.fn(), close: vi.fn() } }
  update(newest)
  const bubble = tree.root.findAll(node => node.type === 'MessageBubbleStub')[0]!.props as unknown as MessageBubbleProps
  const answer: BlockAnswerRequest = { kind: 'choice', answer: { blockId: 'block', selectedIds: ['a'] }, labels: ['A'] }
  void bubble.onSendMessage!('Hello')
  void bubble.blockAnswerInteraction!.send(answer)
  void bubble.blockAnswerInteraction!.close!('block')
  expect(newest.sendMessage).toHaveBeenCalledWith('Hello')
  expect(newest.blockAnswerInteraction.send).toHaveBeenCalledWith(answer)
  expect(newest.blockAnswerInteraction.close).toHaveBeenCalledWith('block')
})

const asked: ChatMessage = { id: 'asked', role: 'user', content: 'Como foi minha semana?', timestamp: new Date() }
const answer: ChatMessage = { id: 'answer', role: 'ai', content: 'Uma boa semana.', timestamp: new Date() }

function limitedChat(messages: ChatMessage[], state: Partial<ChatController> = {}): ChatController {
  return { ...buildChat(), messages, atMessageLimit: false, isOnline: true, limitTitle: 'limit', limitLine: 'line', ...state }
}
const threads = () => tree.root.findAll(node => node.type === FlatList).length

it.each([
  { name: 'after the conversation opened', opened: [] as ChatMessage[], streaming: null },
  { name: 'while the conversation opened', opened: [asked, answer], streaming: 'answer' },
])('keeps the last answer of the allowance on the screen when it started $name', ({ opened, streaming }) => {
  mount(limitedChat(opened, { streamingMessageId: streaming }))
  update(limitedChat([asked, answer], { atMessageLimit: true }))
  expect(threads()).toBe(1)
})

it.each([
  { name: 'at the limit from the start', first: { atMessageLimit: true } },
  { name: 'when the allowance loads after it', first: {} },
])('shows the limit to a person who opens an older conversation $name', ({ first }) => {
  mount(limitedChat([asked, answer], first))
  update(limitedChat([asked, answer], { atMessageLimit: true }))
  expect(threads()).toBe(0)
})

it('draws no turn again while the person types', () => {
  const drawn = { turns: 0 }
  const messages = Array.from({ length: 4 }, (_, index): ChatMessage => Object.defineProperty(
    { id: `turn-${index}`, role: index % 2 ? 'ai' : 'user', content: `Turn ${index}`, timestamp: new Date() },
    'proactiveItem', { enumerable: true, get: () => { drawn.turns += 1; return undefined } }))
  const chat = { ...buildChat(), messages }
  const typed = (value: string): ChatController => ({ ...chat, sendMessage: vi.fn(), composerProps: { ...chat.composerProps, value } })
  mount(typed(''))
  update(typed('H'))
  const before = drawn.turns
  expect(before).toBeGreaterThan(0)
  update(typed('He'))
  update(typed('Hel'))
  expect(drawn.turns - before).toBe(0)
})
