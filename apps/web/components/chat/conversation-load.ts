import { nextTask } from '@orbit/shared/utils'

type Conversation = typeof import('@/components/chat/conversation')

let warming: Promise<Conversation> | undefined

async function loadInParts(): Promise<Conversation> {
  const { conversationParts: [bubble, goal, conversation] } = await import('@/components/chat/conversation-parts')
  for (const part of [bubble, goal]) {
    await part()
    await nextTask()
  }
  return conversation()
}

/**
 * Loads the conversation at the first touch or hover of a control that opens it. Each part runs its code in its own task,
 * so the press that follows never waits for all of it. A load that failed starts again at the next call.
 * https://web.dev/articles/optimize-long-tasks
 */
export function warmConversation(): Promise<Conversation> {
  warming ??= loadInParts().catch((error: unknown) => { warming = undefined; throw error })
  return warming
}

/** The conversation for the screen: the load that a touch or a hover started, or a new one. */
export function loadConversation(): Promise<Conversation> {
  return warming ?? import('@/components/chat/conversation')
}
