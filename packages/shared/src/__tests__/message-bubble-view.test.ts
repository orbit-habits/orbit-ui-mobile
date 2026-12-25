import { gamificationCardFixture } from '../test-support/gamification-card-fixtures'
import { expect, it, vi } from 'vitest'
import { getMessageBubbleOperations, getMessageBubbleView, type MessageBubbleProps } from '../chat/message-bubble'
import { createMessageContexts } from '../chat/message-context'
import type { ChatMessage } from '../types/chat'
import { makeActionResult, makeAgentOperationResult, makeClarificationPreviewMessage, makeHeldHabitMessage } from '../test-support/chat-fixtures'
import { choiceBlockFixture } from '../test-support/choice-fixtures'
import type { ChatStoreState } from '../stores/chat-store'

const around = (messages: ChatMessage[], index: number) => createMessageContexts()(messages)[index]

it('keeps ordered parts, hides empty prose and expires only after unrelated messages', () => {
  const message = makeHeldHabitMessage({ content: '', parts: [
    { type: 'text', text: '---' },
    { type: 'block', kind: 'choice', block: choiceBlockFixture },
    { type: 'text', text: 'Hello [[orbit:open:today]]' },
  ] })
  const ownAnswer = { ...message, id: 'answer', role: 'user' as const, answerToBlockId: choiceBlockFixture.blockId }
  const view = getMessageBubbleView({ message, context: around([message, ownAnswer], 0) }, new Set())
  expect(view.parts).toMatchObject([{ type: 'block', key: 1, expired: false }, { type: 'text', key: 2, text: 'Hello', showImage: false }])
  expect(getMessageBubbleView({ message, context: around([message, { ...ownAnswer, answerToBlockId: undefined }], 0) }, new Set()).parts[0]).toMatchObject({ expired: true })
  expect(getMessageBubbleView({ message: { ...message, role: 'user', content: '[[orbit:open:today]]' } }, new Set()).parts).toEqual([
    { type: 'text', key: 0, text: '[[orbit:open:today]]', showImage: false },
  ])
  expect(getMessageBubbleView({ message: { ...message, parts: undefined, content: 'Streaming [[orbit:open' }, isStreaming: true }, new Set()).parts).toMatchObject([{ type: 'text', text: 'Streaming' }])
  expect(getMessageBubbleView({ message: { ...message, imageUrl: 'attachment' } }, new Set()).parts[0]).toMatchObject({ key: 0, showImage: true })
})

it('retains suggestion props and filters a dismissed suggestion by its stable key', () => {
  const message = makeHeldHabitMessage({ pendingOperations: [], actions: [makeActionResult({
    status: 'Suggestion', entityId: 'suggestion', entityName: 'Walk', suggestedSubHabits: [{ title: 'Morning' }, { title: 'Evening' }],
  })] })
  expect(getMessageBubbleView({ message }, new Set()).suggestions).toEqual([
    { key: 'suggestion', cardKey: 'held-habit-message:suggestion', parentName: 'Walk', subHabits: [{ title: 'Morning' }, { title: 'Evening' }], warning: undefined },
  ])
  expect(getMessageBubbleView({ message }, new Set(['suggestion'])).suggestions).toEqual([])
})

it('writes clarification previews and operation patches against the current message, then restores them', () => {
  let message = makeClarificationPreviewMessage()
  const transition: ChatStoreState['transitionMessage'] = (id, update) => {
    expect(id).toBe(message.id)
    message = update(message)
  }
  const callbacks = { onPendingOperationConfirmExecute: vi.fn(), onPendingOperationPrepareStepUp: vi.fn(), onPendingOperationVerifyStepUp: vi.fn() }
  const props = (): MessageBubbleProps => ({ message, ...callbacks })
  const clarification = getMessageBubbleOperations(props(), transition).clarifications[0]!
  const operation = makeHeldHabitMessage().pendingOperations![0]!
  clarification.onPreview(operation)
  clarification.onStateChange(operation.id, { editedItemIds: ['chosen'] })
  const restored = getMessageBubbleOperations(props(), transition).clarifications[0]!
  expect(restored.pendingOperation).toEqual(operation)
  expect(restored.savedState).toEqual({ editedItemIds: ['chosen'] })
  message = { ...message, pendingOperations: [operation] }
  const pending = getMessageBubbleOperations(props(), transition).pendingOperations[0]!
  pending.onStateChange({ dismissed: true })
  expect(getMessageBubbleOperations(props(), transition).pendingOperations[0]!.savedState).toEqual({ editedItemIds: ['chosen'], dismissed: true })
  expect(pending.onConfirmExecute).toBe(callbacks.onPendingOperationConfirmExecute)
  expect(pending.onPrepareStepUp).toBe(callbacks.onPendingOperationPrepareStepUp)
  expect(pending.onVerifyStepUp).toBe(callbacks.onPendingOperationVerifyStepUp)
  expect(getMessageBubbleOperations({ message }, transition).pendingOperations).toEqual([])
})

it.each([
  { status: 'done' as const }, { rejected: true }, { stale: true },
  { operation: makeHeldHabitMessage().pendingOperations![0]!, editedItemIds: ['chosen'] },
])('keeps repeated operation ownership and durable state on its first reply: %j', savedState => {
  const original = makeHeldHabitMessage()
  const operation = original.pendingOperations![0]!
  original.pendingOperationStates = { [operation.id]: savedState }
  const callbacks = { onPendingOperationConfirmExecute: vi.fn(), onPendingOperationPrepareStepUp: vi.fn(), onPendingOperationVerifyStepUp: vi.fn() }
  const later = { ...makeHeldHabitMessage(), id: 'later-reply' }
  expect(getMessageBubbleOperations({ message: original, context: around([original, later], 0), ...callbacks }, vi.fn()).pendingOperations[0]?.savedState).toEqual(savedState)
  expect(getMessageBubbleOperations({ message: later, context: around([original, later], 1), ...callbacks }, vi.fn()).pendingOperations).toHaveLength(0)
  const clarified = makeClarificationPreviewMessage({ clarificationPreviews: { 'clarification-id': operation } })
  expect(getMessageBubbleOperations({ message: later, context: around([clarified, later], 1), ...callbacks }, vi.fn()).pendingOperations).toHaveLength(0)
})

it.each((['onPendingOperationConfirmExecute', 'onPendingOperationPrepareStepUp', 'onPendingOperationVerifyStepUp'] as const).flatMap(missing => [false, true].map(earlier => ({ missing, earlier }))))('leaves clarification ownership available without $missing (earlier=$earlier)', ({ missing, earlier }) => {
  const operation = makeHeldHabitMessage().pendingOperations![0]!
  const message = makeClarificationPreviewMessage({ pendingOperations: [operation] })
  message.clarificationPreviews = { [message.actions![0]!.clarificationRequest!.operationId]: operation }
  const callbacks = { onPendingOperationConfirmExecute: vi.fn(), onPendingOperationPrepareStepUp: vi.fn(), onPendingOperationVerifyStepUp: vi.fn(), [missing]: undefined }
  const owned = getMessageBubbleOperations({ message, context: earlier ? around([makeHeldHabitMessage({ pendingOperations: [operation] }), message], 1) : undefined, ...callbacks }, vi.fn())
  expect(owned.pendingOperations).toHaveLength(0)
  expect(owned.clarifications).toHaveLength(1)
  expect(owned.clarifications[0]?.pendingOperation).toEqual(operation)
})

it('replays a repeated terminal result in its original preview instead of adding a second outcome', () => {
  const original = makeHeldHabitMessage()
  const operationId = original.pendingOperations![0]!.id
  const operation = { ...makeAgentOperationResult('Failed', 1), pendingOperationId: operationId }
  const later = makeHeldHabitMessage({ id: 'retry-result', pendingOperations: [], actions: [], operations: [operation] })
  const callbacks = { onPendingOperationConfirmExecute: vi.fn(), onPendingOperationPrepareStepUp: vi.fn(), onPendingOperationVerifyStepUp: vi.fn() }
  expect(getMessageBubbleOperations({ message: original, context: around([original, later], 0), ...callbacks }, vi.fn()).pendingOperations[0]!.savedState).toMatchObject({ status: 'failed', completedOperation: operation })
  expect(getMessageBubbleView({ message: later, context: around([original, later], 1), ...callbacks }, new Set()).outcomes).toEqual([])
  expect(getMessageBubbleView({ message: later, context: around([original, later], 1) }, new Set()).outcomes).toHaveLength(1)
})

it('retains one existing Conquistas related action for a gamification read', () => {
  const view = getMessageBubbleView({ message: {
    id: 'gamification', role: 'ai', content: '', timestamp: new Date(),
    parts: [{ type: 'block', kind: 'gamification', block: gamificationCardFixture }],
    relatedSurfaces: ['gamification'],
  } }, new Set())
  expect(view.relatedSurfaces).toEqual([{
    id: 'gamification', labelKey: 'chat.related.surface.gamification',
    webRoute: '/progress/achievements', mobileRoute: '/progress/achievements',
  }])
})

it('reads the context of every message in one pass and keeps the context of a message that did not change', () => {
  const block = (id: string) => ({ ...makeHeldHabitMessage({ content: '', parts: [{ type: 'block' as const, kind: 'choice' as const, block: { ...choiceBlockFixture, blockId: id } }] }), id: `ai-${id}` })
  const first = block('a')
  const answer = { ...first, id: 'user-a', role: 'user' as const, answerToBlockId: 'a', parts: undefined, content: 'yes' }
  const contexts = createMessageContexts()
  const before = contexts([first, answer])
  expect(before[0]).toMatchObject({ hasLater: true, laterAnswer: 'a' })
  expect(before[1]).toMatchObject({ hasLater: false })
  const reply = block('b')
  const after = contexts([first, answer, reply])
  expect(after[0]).toMatchObject({ hasLater: true, laterAnswer: null })
  const same = contexts([first, answer, { ...reply, content: 'more' }])
  expect(same[0]).toBe(after[0])
  expect(getMessageBubbleView({ message: first, context: after[0] }, new Set()).parts[0]).toMatchObject({ expired: true })
  expect(getMessageBubbleView({ message: first, context: before[0] }, new Set()).parts[0]).toMatchObject({ expired: false })
})
