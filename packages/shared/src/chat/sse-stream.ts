import { chatStreamEventSchema, type ChatPart, type ChatResponse, type ChatStreamEvent } from '../types/chat'
import type { AstraPlan, AstraPlanStep } from '../types/astra-plan'

interface ChatSseParser {
  feed: (chunk: string) => ChatStreamEvent[]
}

export function createChatSseParser(onUnreadable?: (fields: string) => void): ChatSseParser {
  let buffer = ''

  return {
    feed(chunk) {
      buffer = (buffer + chunk).replaceAll('\r\n', '\n')
      const events: ChatStreamEvent[] = []

      let separatorIndex = buffer.indexOf('\n\n')
      while (separatorIndex !== -1) {
        const block = buffer.slice(0, separatorIndex)
        buffer = buffer.slice(separatorIndex + 2)

        const event = parseEventBlock(block, onUnreadable)
        if (event) events.push(event)

        separatorIndex = buffer.indexOf('\n\n')
      }

      return events
    },
  }
}

export interface ChatStreamCallbacks {
  onDelta: (text: string) => void
  onPart?: (part: ChatPart) => void
  onReset: () => void
  onRound?: (iteration: number) => void
  onStep?: (step: { domain: string; access: string }) => void
  onPlan?: (plan: AstraPlan) => void
  onPlanStep?: (planId: string, step: AstraPlanStep) => void
  onTerminal?: () => void
}

export type ChatStreamOutcome =
  | { kind: 'final'; response: ChatResponse }
  | { kind: 'error'; status: number; error: string; code: string | null }
  | { kind: 'incomplete'; unreadable?: string }

/**
 * Drives the chat SSE protocol over any text-chunk source: dispatches
 * delta/reset/round to the callbacks and resolves on the stream's terminal
 * event. Resolves `incomplete` when the source ends without final or error,
 * which callers must treat as a failed send.
 */
export async function consumeChatSseStream(
  chunks: AsyncIterable<string>,
  callbacks: ChatStreamCallbacks,
): Promise<ChatStreamOutcome> {
  let unreadable: string | undefined
  const parser = createChatSseParser(fields => { unreadable = fields })

  for await (const chunk of chunks) {
    for (const event of parser.feed(chunk)) {
      switch (event.type) {
        case 'delta':
          callbacks.onDelta(event.text)
          break
        case 'part':
          callbacks.onPart?.(event.part)
          break
        case 'reset':
          callbacks.onReset()
          break
        case 'round':
          callbacks.onRound?.(event.iteration)
          break
        case 'step':
          callbacks.onStep?.({ domain: event.domain, access: event.access })
          break
        case 'plan':
          callbacks.onPlan?.(event.plan)
          break
        case 'plan_step':
          callbacks.onPlanStep?.(event.planId, event.planStep)
          break
        case 'final':
          callbacks.onTerminal?.()
          return { kind: 'final', response: event.response }
        case 'error':
          callbacks.onTerminal?.()
          return { kind: 'error', status: event.status, error: event.error, code: event.code ?? null }
        case 'started':
          break
      }
    }
  }

  return unreadable ? { kind: 'incomplete', unreadable } : { kind: 'incomplete' }
}

function parseEventBlock(block: string, onUnreadable?: (fields: string) => void): ChatStreamEvent | null {
  const payload = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).trimStart())
    .join('\n')

  if (!payload) return null

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(payload)
  } catch {
    return null
  }

  const result = chatStreamEventSchema.safeParse(parsedJson)
  if (result.success) return result.data
  onUnreadable?.(result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.code}`).join(', '))
  return null
}
