import React, { useState } from 'react'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import { act, create, type ReactTestInstance } from 'react-test-renderer'
import { FlatList, type FlatListProps } from 'react-native'
import type { ChatMessage } from '@orbit/shared/types'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { renderedText } from '../../support/react-test-renderer'
import { __emitKeyboardEvent } from '../../../test-mocks/react-native'
import { Composer } from '@/components/shell/composer'
import { usePendingOperationExecution } from '@/hooks/use-pending-operation-execution'
import { AstraConversation } from '@/components/chat/conversation'
import { breakdownSubHabits, makeActionResult, makeAgentOperationResult, makeBulkCreateResponse, makeClarificationPreviewMessage, makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))

vi.mock('react-i18next', () => ({ initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ i18n: { language: 'pt-BR' }, t: (key: string) => key }) }))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/ui/markdown', () => ({ Markdown: ({ children }: { children: string }) => React.createElement('Markdown', null, children) }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/lib/api-client', () => ({ apiClient: (path: string) => path.split('?')[0] === API.ai.pendingOperationRefresh('refresh') ? mutations.refresh() : mutations.revise() }))
vi.mock('@/components/ui/confirm-sheet', () => ({ ConfirmSheet: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) => open ? React.createElement('ConfirmBreakdown', { onConfirm }) : null }))
vi.mock('@/components/ui/sheet', async () => await import('../../support/sheet-double'))
vi.mock('react-native', async (importOriginal) => {
  const original = await importOriginal<typeof import('react-native')>()
  return { ...original, FlatList: React.forwardRef<FlatList<ChatMessage>, FlatListProps<ChatMessage>>((props, ref) => {
    React.useImperativeHandle(ref, () => ({ scrollToEnd, scrollToOffset }) as unknown as FlatList<ChatMessage>)
    return <original.View {...props}>{Array.from(props.data ?? []).map((item, index) => <React.Fragment key={item.id}>{props.renderItem?.({ item, index, separators: { highlight: () => {}, unhighlight: () => {}, updateProps: () => {} } })}</React.Fragment>)}</original.View>
  }) }
})

const viewport = { offset: 163.5, height: 1400, visibleHeight: 500 }
const scrollToEnd = vi.fn(() => { scroll(viewport.height - viewport.visibleHeight) })
const scrollToOffset = vi.fn(({ offset }: { offset: number }) => { scroll(offset) })
const mutations = vi.hoisted(() => ({ refresh: vi.fn(), revise: vi.fn(), breakdown: vi.fn(), clarification: vi.fn() }))
vi.mock('@/hooks/use-habits', () => ({ useBulkCreateHabits: () => ({ mutateAsync: mutations.breakdown, isPending: false }) }))

vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({ mutateAsync: mutations.breakdown, isPending: false }) }
})
vi.mock('@/hooks/use-resolve-clarification', () => ({ useResolveClarification: () => ({ mutateAsync: mutations.clarification, isPending: false }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { uses24HourClock: false } }) }))
vi.mock('@/components/shell/composer', () => ({ Composer: () => null }))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: () => null }))


type ChatController = Parameters<typeof AstraConversation>[0]['chat']
type CardOperation = 'refresh' | 'revise' | 'breakdown' | 'clarification'
const cardOperations: CardOperation[] = ['refresh', 'revise', 'breakdown', 'clarification']

function messagesFor(operations: CardOperation[]) {
  return operations.map((operation) => {
    if (operation === 'clarification') return makeClarificationPreviewMessage({ id: operation })
    if (operation === 'breakdown') return makeHeldHabitMessage({ id: operation, pendingOperations: [], actions: [makeActionResult({ type: 'SuggestBreakdown', status: 'Suggestion', suggestedSubHabits: breakdownSubHabits })] })
    const message = makeHeldHabitMessage({ id: operation })
    const preview = message.pendingOperations![0]!
    preview.id = operation
    const first = preview.items![0]!
    preview.items = [first, { ...first, itemId: 'second', entityName: 'Second habit', fields: first.fields.map(field => ({ ...field, entityId: 'second', entityName: 'Second habit' })) }]
    preview.changeTargetCount = 2
    if (operation === 'refresh') message.pendingOperationStates = { [operation]: { stale: true } }
    return message
  })
}

function successFor(operation: CardOperation) {
  if (operation === 'breakdown') return makeBulkCreateResponse(['Success', 'Success'])
  if (operation === 'clarification') return { operation: makeAgentOperationResult('Succeeded', 1) }
  const preview = messagesFor([operation])[0]!.pendingOperations![0]!
  return { isSuccess: true, error: null, pendingOperationId: operation, cancelled: false, preview: {
    items: preview.items!.slice(1), changes: [], changeTargetCount: 1, previewFingerprint: 'updated-preview',
  } }
}

function deferOperation(operation: CardOperation) {
  let resolve!: (response: unknown) => void
  let reject!: (error: Error) => void
  const pending = new Promise((finish, fail) => { resolve = finish; reject = fail })
  mutations[operation].mockReturnValue(pending)
  return { finish: (failure: boolean) => {
    if (failure) reject(new Error('Request failed'))
    else resolve(successFor(operation))
  } }
}

const onExecuted = () => Promise.resolve()
function CardConversation({ operations }: { operations: CardOperation[] }) {
  const tracked = usePendingOperationExecution({ handleExecutedOperation: onExecuted })
  const [threadScroll] = useState(createChatThreadScroll)
  const [flatListRef] = useState(() => ({ current: null }))
  const chat = { flatListRef, threadScroll, messages: messagesFor(operations).flatMap(message => [{ id: `${message.id}-user`, role: 'user' as const, content: 'My request', timestamp: message.timestamp, imageUrl: null }, { ...message, toolSteps: [{ domain: 'habits', access: 'write' }] }]),
    activeSteps: [], isTyping: false, streamingMessageId: null, showSuggestions: false,
    canShowFollowUps: false, composerProps: { suggestions: [] }, scrollToBottom: () => scrollToEnd(), handleBreakdownConfirmed: vi.fn(), ...tracked,
  } as unknown as ChatController
  return <AstraConversation chat={chat} />
}
interface TestTree { root: ReactTestInstance; unmount(): void }
let tree: TestTree
function press(label: string) {
  const button = tree.root.findAll(node => typeof node.props.onPress === 'function' && (node.props.accessibilityLabel === label || renderedText(node.props.children).includes(label)))[0]!
  const onPress = button.props.onPress as () => void
  onPress()
}
async function start(operation: CardOperation) {
  await act(() => {
    if (operation === 'breakdown') {
      press('chat.preview.approve')
    } else press(operation === 'refresh' ? 'chat.operation.refresh' : operation === 'revise' ? 'chat.operation.remove Beber água' : 'habits.clarification.quickAction.daily')
  })
  if (operation === 'breakdown') await act(() => { (tree.root.findAll(node => (node.type as unknown) === 'ConfirmBreakdown')[0]!.props.onConfirm as () => void)() })
  await act(async () => { await vi.waitFor(() => expect(mutations[operation]).toHaveBeenCalled()) })
}
function expectBusy(busy: boolean) { expect(tree.root.findAll(node => node.type === FlatList)[0]!.props.accessibilityState).toEqual({ busy }) }
beforeEach(() => { vi.clearAllMocks(); viewport.offset = 163.5; viewport.height = 1400; viewport.visibleHeight = 500 })
afterEach(() => { void act(() => tree.unmount()); vi.unstubAllGlobals() })

it.each(cardOperations.flatMap(operation => [false, true].map(failure => ({ operation, failure }))))('reports $operation busy until settlement (failure=$failure)', async ({ operation, failure }) => {
  const deferred = deferOperation(operation)
  void act(() => { tree = create(<CardConversation operations={[operation]} />) })
  expectBusy(false)
  await start(operation)
  expectBusy(true)
  await act(async () => { deferred.finish(failure); await Promise.resolve() })
  expectBusy(false)
})
it.each([['refresh', 'revise'], ['breakdown', 'clarification']] as CardOperation[][])('keeps overlapping %s and %s busy until both settle', async (first, second) => {
  const one = deferOperation(first), two = deferOperation(second)
  void act(() => { tree = create(<CardConversation operations={[first, second]} />) })
  await start(first); await start(second)
  expectBusy(true)
  await act(async () => { one.finish(false); await Promise.resolve() })
  expectBusy(true)
  await act(async () => { two.finish(true); await Promise.resolve() })
  expectBusy(false)
})

function listProps() {
  return tree.root.findAll(node => node.type === FlatList)[0]!.props as unknown as FlatListProps<ChatMessage>
}
function scroll(offset: number) {
  viewport.offset = offset
  listProps().onScroll?.({ nativeEvent: { contentOffset: { x: 0, y: offset }, contentSize: { width: 412, height: viewport.height }, layoutMeasurement: { width: 412, height: viewport.visibleHeight } } } as Parameters<NonNullable<FlatListProps<ChatMessage>['onScroll']>>[0])
}

it('opens and reopens a retained thread at its newest message', async () => {
  await act(() => { tree = create(<CardConversation operations={['clarification']} />) })
  await act(() => { listProps().onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 412, height: 500 } } } as Parameters<NonNullable<FlatListProps<ChatMessage>['onLayout']>>[0]) })
  expect(viewport.offset).toBe(900)
  scroll(100)
  await act(() => { tree.unmount(); tree = create(<CardConversation operations={['clarification']} />) })
  await act(() => { listProps().onContentSizeChange?.(412, 1400) })
  expect(viewport.offset).toBe(900)
  expect(scrollToEnd).toHaveBeenCalledWith({ animated: false })
})

it.each([false, true])('reveals the clarification preview actions unless reading earlier messages (reading=%s)', async reading => {
  let finish!: (response: unknown) => void
  mutations.clarification.mockReturnValue(new Promise(resolve => { finish = resolve }))
  await act(() => { tree = create(<CardConversation operations={['clarification']} />) })
  await act(() => { listProps().onContentSizeChange?.(412, 1400) })
  scroll(900)
  await start('clarification')
  if (reading) scroll(100)
  scrollToEnd.mockClear()
  await act(async () => {
    finish({ operation: makeAgentOperationResult('PendingConfirmation', 1), pendingOperation: makeHeldHabitMessage().pendingOperations![0]! })
    await Promise.resolve()
  })
  expect(tree.root.findAll(node => typeof node.props.onPress === 'function' && renderedText(node.props.children).includes('chat.operation.approve')).length).toBeGreaterThan(0)
  viewport.height = 1800
  await act(() => { listProps().onContentSizeChange?.(412, 1800) })
  expect(viewport.offset).toBe(reading ? 100 : 1300)
  if (reading) expect(scrollToEnd).not.toHaveBeenCalled()
})

it.each(['following', 'before keyboard', 'while queued'])('keeps following reply growth through keyboard dismissal unless reading earlier (reading=%s)', async mode => {
  const reading = mode !== 'following'
  const frames: ((time: number) => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => frames.push(callback))
  const flushFrames = () => { for (const frame of frames.splice(0)) frame(0) }
  const layout = () => listProps().onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 412, height: viewport.visibleHeight } } } as Parameters<NonNullable<FlatListProps<ChatMessage>['onLayout']>>[0])
  await act(() => { tree = create(<CardConversation operations={['clarification']} />) })
  await act(() => { listProps().onContentSizeChange?.(412, 1400) })
  expect(viewport.offset).toBe(900)
  await act(() => {
    if (mode === 'before keyboard') scroll(100)
    const focus = tree.root.findAll(node => node.type === Composer)[0]!.props.onInputFocus as () => void
    focus()
    __emitKeyboardEvent('keyboardDidShow')
    if (mode === 'while queued') scroll(100)
    viewport.visibleHeight = 250
    flushFrames()
    layout()
  })
  expect(viewport.offset).toBe(reading ? 100 : 1150)
  scrollToEnd.mockClear()
  await act(() => { viewport.height = 1800; listProps().onContentSizeChange?.(412, 1800) })
  expect(viewport.offset).toBe(reading ? 100 : 1550)
  await act(() => {
    __emitKeyboardEvent('keyboardDidHide')
    viewport.visibleHeight = 500
    layout()
    flushFrames()
  })
  expect(viewport.offset).toBe(reading ? 100 : 1300)
  await act(() => { viewport.height = 2000; listProps().onContentSizeChange?.(412, 2000) })
  expect(viewport.offset).toBe(reading ? 100 : 1500)
  expect(scrollToOffset).not.toHaveBeenCalled()
  if (reading) expect(scrollToEnd).not.toHaveBeenCalled()
  else expect(scrollToEnd).toHaveBeenCalledWith({ animated: false })
})

it('keeps the completed trace after its own reply blocks and request', async () => {
  await act(() => { tree = create(<CardConversation operations={['revise']} />) })
  const nodes = tree.root.findAll(node => (typeof node.type === 'string' && ['thinking-trace-completed', 'pending-band', 'block-frame-resting'].includes(String(node.props.testID)))
    || (['Markdown', 'Text'].includes(String(node.type)) && node.props.children === 'My request'))
  expect(nodes.map(node => node.props.testID ?? 'request')).toEqual(['request', 'pending-band', 'thinking-trace-completed'])
})
