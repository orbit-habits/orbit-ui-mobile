import type { ChatMessage } from '../types/chat'

type SettledOperation = NonNullable<ChatMessage['operations']>[number]

/**
 * What one message needs to know about the other messages of its conversation, as small values.
 * Each field is only about the ids that this message names, so it does not grow with the length of the conversation.
 */
export interface MessageContext {
  /** True when a message follows this one. */
  hasLater: boolean
  /** The block that every later message answers. `null` when the later messages answer different blocks, `undefined` when they answer none. */
  laterAnswer: string | null | undefined
  /** The ids of this message that an earlier message already shows, as a pending operation or as a clarification preview. */
  earlierOperationIds: ReadonlySet<string>
  /** The ids of this message that an earlier message already shows as a clarification preview. */
  earlierPreviewIds: ReadonlySet<string>
  /** The last result that a later message holds for each pending operation of this message, except a result that still waits for confirmation. */
  laterOperations: ReadonlyMap<string, SettledOperation>
}

const NO_IDS: ReadonlySet<string> = new Set()
const NO_OPERATIONS: ReadonlyMap<string, SettledOperation> = new Map()

/** The context of a message that has no other message around it. */
export const NO_MESSAGE_CONTEXT: MessageContext = {
  hasLater: false, laterAnswer: undefined, earlierOperationIds: NO_IDS, earlierPreviewIds: NO_IDS, laterOperations: NO_OPERATIONS,
}

function previewOperationIds(message: ChatMessage): string[] {
  return Object.values(message.clarificationPreviews ?? {}).map(operation => operation.id)
}

function pendingOperationIds(message: ChatMessage): string[] {
  return (message.pendingOperations ?? []).map(operation => operation.id)
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a === b || (a.size === b.size && [...a].every(id => b.has(id)))
}

function sameOperations(a: ReadonlyMap<string, SettledOperation>, b: ReadonlyMap<string, SettledOperation>): boolean {
  return a === b || (a.size === b.size && [...a].every(([id, operation]) => b.get(id) === operation))
}

function sameContext(a: MessageContext, b: MessageContext): boolean {
  return a.hasLater === b.hasLater && a.laterAnswer === b.laterAnswer && sameSet(a.earlierOperationIds, b.earlierOperationIds)
    && sameSet(a.earlierPreviewIds, b.earlierPreviewIds) && sameOperations(a.laterOperations, b.laterOperations)
}

function pick(ids: Iterable<string>, keep: (id: string) => boolean): ReadonlySet<string> {
  const picked = new Set<string>()
  for (const id of ids) if (keep(id)) picked.add(id)
  return picked.size === 0 ? NO_IDS : picked
}

interface OperationIndex {
  first: Map<string, number>
  firstPreview: Map<string, number>
  lastSettled: Map<string, { index: number; operation: SettledOperation }>
}

function indexOperations(messages: readonly ChatMessage[]): OperationIndex {
  const found: OperationIndex = { first: new Map(), firstPreview: new Map(), lastSettled: new Map() }
  messages.forEach((message, index) => {
    for (const id of pendingOperationIds(message)) if (!found.first.has(id)) found.first.set(id, index)
    for (const id of previewOperationIds(message)) {
      if (!found.first.has(id)) found.first.set(id, index)
      if (!found.firstPreview.has(id)) found.firstPreview.set(id, index)
    }
    for (const operation of message.operations ?? []) {
      if (operation.pendingOperationId && operation.status !== 'PendingConfirmation') found.lastSettled.set(operation.pendingOperationId, { index, operation })
    }
  })
  return found
}

function namedOperationIds(message: ChatMessage): string[] {
  return [...pendingOperationIds(message), ...previewOperationIds(message), ...(message.operations ?? []).flatMap(operation => operation.pendingOperationId ?? []),
    ...(message.policyDenials ?? []).flatMap(denial => denial.pendingOperationId ?? [])]
}

function operationContext(message: ChatMessage, index: number, found: OperationIndex) {
  const laterOperations = new Map<string, SettledOperation>()
  for (const id of [...pendingOperationIds(message), ...previewOperationIds(message)]) {
    const settled = found.lastSettled.get(id)
    if (settled && settled.index > index) laterOperations.set(id, settled.operation)
  }
  const named = namedOperationIds(message)
  return {
    earlierOperationIds: pick(named, id => (found.first.get(id) ?? Infinity) < index),
    earlierPreviewIds: pick(named, id => (found.firstPreview.get(id) ?? Infinity) < index),
    laterOperations: laterOperations.size === 0 ? NO_OPERATIONS : laterOperations,
  }
}

/**
 * Makes a function that reads the context of every message of a conversation in one pass, so a bubble never walks the other messages.
 * The function keeps the context object of a message while its values stay the same, so a bubble that reads it skips a render
 * when only another message changes.
 */
export function createMessageContexts(): (messages: readonly ChatMessage[]) => readonly MessageContext[] {
  let previous = new Map<string, MessageContext>()
  return (messages) => {
    const found = indexOperations(messages)
    const contexts = new Array<MessageContext>(messages.length)
    let answered = false
    let uniform = true
    let common: string | undefined
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]!
      const laterAnswer = !answered ? undefined : uniform ? common : null
      const next: MessageContext = { hasLater: answered, laterAnswer, ...operationContext(message, index, found) }
      const kept = previous.get(message.id)
      contexts[index] = kept && sameContext(kept, next) ? kept : next
      if (!answered) { answered = true; common = message.answerToBlockId } else if (common !== message.answerToBlockId) uniform = false
    }
    previous = new Map(messages.map((message, index) => [message.id, contexts[index]!]))
    return contexts
  }
}
