import type { ChatMessage, ChatPart, ChatResponse } from '../types/chat'

function buildChatParts(response: Omit<ChatResponse, 'actions'>): ChatPart[] {
  const text: ChatPart = { type: 'text', text: response.aiMessage || '' }
  if (response.parts != null) {
    const parts = response.parts.filter(part => part !== null)
    const identities = new Set<string>()
    if (parts.length > 0) return parts.filter(part => {
      if (part.type !== 'block') return true
      const identity = 'blockId' in part.block ? part.block.blockId
        : 'read' in part.block ? part.block.read?.queryId : undefined
      if (!identity) return true
      const key = `${part.kind}:${identity}`
      if (identities.has(key)) return false
      identities.add(key)
      return true
    })
  }
  return [
    text,
    ...(response.habitList ? [{ type: 'block', kind: 'habitList', block: response.habitList } as const] : []),
    ...(response.goalList ? [{ type: 'block', kind: 'goalList', block: response.goalList } as const] : []),
    ...(response.metricsCard ? [{ type: 'block', kind: 'metrics', block: response.metricsCard } as const] : []),
    ...(response.periodInsight ? [{ type: 'block', kind: 'periodInsight', block: response.periodInsight } as const] : []),
    ...(response.daySummary ? [{ type: 'block', kind: 'daySummary', block: response.daySummary } as const] : []),
    ...(response.streak ? [{ type: 'block', kind: 'streak', block: response.streak } as const] : []),
    ...(response.calendar ? [{ type: 'block', kind: 'calendar', block: response.calendar } as const] : []),
    ...(response.recordLists?.map(block => ({ type: 'block', kind: 'recordList', block } as const)) ?? []),
    ...(response.accountRows ? [{ type: 'block', kind: 'accountRows', block: response.accountRows } as const] : []),
  ]
}

/** The words of a live answer join its last text, or start a new text after a block. */
export function appendLiveText(message: ChatMessage, text: string): ChatMessage {
  const content = message.content + text
  if (!message.parts) return { ...message, content }
  const last = message.parts.at(-1)
  const parts: ChatPart[] = last?.type === 'text'
    ? [...message.parts.slice(0, -1), { ...last, text: last.text + text }]
    : [...message.parts, { type: 'text', text }]
  return { ...message, content, parts }
}

/** A finished block of a live answer takes its place after the words that came before it. */
export function appendLivePart(message: ChatMessage, part: ChatPart): ChatMessage {
  if (!part) return message
  if (part.type === 'text') return appendLiveText(message, part.text)
  return { ...message, parts: [...getChatMessageParts(message), part] }
}

export function getChatMessageParts(message: ChatMessage): ChatPart[] {
  return buildChatParts({ ...message, aiMessage: message.content })
}

export function buildChatFinalMessageFields(
  response: ChatResponse,
  toolSteps: NonNullable<ChatMessage['toolSteps']>,
): Omit<ChatResponse, 'aiMessage'> & { content: string; toolSteps: NonNullable<ChatMessage['toolSteps']> } {
  const { aiMessage, ...fields } = response
  return { ...fields, content: aiMessage || '', parts: buildChatParts(response), toolSteps }
}
