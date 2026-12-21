import { classifySendFailure } from '../hooks/chat-composer-core'
import type { ChatStoreState } from '../stores/chat-store'
import type { BlockAnswer, ChatClientContext } from '../types/chat'
import { blockAnswerErrorKey, formatBlockAnswer, isSameBlockAnswer, recordBlockAnswer, type BlockAnswerRequest, type BlockAnswerResult } from './block-answer'

export interface ChatStreamRequest<Image> {
  content: string
  messageCost: 0 | 1
  image: Image | null
  blockAnswer?: BlockAnswer
  messageOrigin?: 'followUp'
  previousStartingStep?: ChatClientContext['previousStartingStep']
  selectedOfferKey?: ChatClientContext['selectedOfferKey']
  intendedAccountId?: string | null
}

export type ChatStreamResult =
  | { kind: 'final' }
  | { kind: 'failed'; failure: { status: number | null; error: string; code: string | null; cause?: unknown }; draftMessageId: string | null }
  | { kind: 'cancelled' }

interface BlockAnswerFailureReport {
  tags: { operation: 'chat_block_answer'; status: string; code: string; block_kind: BlockAnswerRequest['kind'] }
  extra: { cause: string }
}

function causeText(cause: unknown): string {
  if (cause instanceof Error) return `${cause.name}: ${cause.message}`
  return typeof cause === 'string' ? cause : 'none'
}

function reportFailedAnswer(context: BlockSubmissionContext, kind: BlockAnswerRequest['kind'], failure: { status: number | null; code: string | null; cause?: unknown }): void {
  context.reportFailure(new Error('Card answer send failed'), {
    tags: { operation: 'chat_block_answer', status: String(failure.status ?? 'none'), code: failure.code ?? 'none', block_kind: kind },
    extra: { cause: causeText(failure.cause) },
  })
}

interface BlockSubmissionContext {
  reportFailure: (error: Error, report: BlockAnswerFailureReport) => void
  isOnline: boolean
  dailyBudgetReached?: boolean
  onAllowanceExceeded: (draftMessageId: string | null) => void
  onDailyBudgetExceeded: (draftMessageId: string | null) => void
  atMessageLimit: boolean
  locale: string
  intendedAccountId?: string | null
  getChat: () => ChatStoreState
  createMessageId: () => string
  conversation: { astraConversationOpen: boolean; setAstraConversationOpen: (open: boolean) => void }
  beginSend: () => void
  run: (request: ChatStreamRequest<never>, onAccepted: () => void) => Promise<ChatStreamResult>
  refreshProfile: () => Promise<void>
  words: { answered: (content: string) => string; closed: string; alreadyAnswered: string }
}

export class BlockAnswerSubmission {
  private inFlight = false
  private uncertainAnswer: BlockAnswer | null = null
  private uncertainRequest: ChatStreamRequest<never> | null = null

  reset(): void {
    this.uncertainAnswer = null
    this.uncertainRequest = null
  }

  private async handleFailure(outcome: Extract<ChatStreamResult, { kind: 'failed' }>, context: BlockSubmissionContext, kind: BlockAnswerRequest['kind']): Promise<BlockAnswerResult | null> {
    const failure = classifySendFailure({ ...outcome.failure, reason: outcome.failure.error })
    if (failure.kind !== 'dailyBudget' && failure.kind !== 'limit') {
      const key = blockAnswerErrorKey(outcome.failure.status, outcome.failure.code)
      if (key === 'error' || key === 'invalid') reportFailedAnswer(context, kind, outcome.failure)
      return null
    }
    this.uncertainAnswer = null
    this.uncertainRequest = null
    if (failure.kind === 'dailyBudget') {
      context.onDailyBudgetExceeded(outcome.draftMessageId)
      return { ok: false, status: outcome.failure.status, code: outcome.failure.code, dailyBudgetReached: true }
    }
    context.onAllowanceExceeded(outcome.draftMessageId)
    await context.refreshProfile()
    return { ok: false, status: outcome.failure.status, code: outcome.failure.code, allowanceReached: true }
  }

  async send(request: BlockAnswerRequest, context: BlockSubmissionContext): Promise<BlockAnswerResult> {
    const chat = context.getChat()
    const recovery = isSameBlockAnswer(request.answer, this.uncertainAnswer)
    if (context.dailyBudgetReached || this.inFlight || chat.isTyping || chat.streamingMessageId !== null || !context.isOnline ||
      (request.kind !== 'pickList' && context.atMessageLimit && !recovery)) return { ok: false, status: null }
    this.inFlight = true
    this.uncertainAnswer = { ...request.answer, selectedIds: [...request.answer.selectedIds] }
    const content = formatBlockAnswer(request.labels, request.answer.freeText, context.locale)
    if (!recovery || !this.uncertainRequest) {
      this.uncertainRequest = { content, messageCost: request.kind === 'pickList' ? 0 : 1, image: null, blockAnswer: request.answer, intendedAccountId: context.intendedAccountId }
    }
    this.uncertainRequest = { ...this.uncertainRequest, messageCost: request.kind === 'pickList' || recovery ? 0 : 1 }
    try {
      if (!context.conversation.astraConversationOpen) context.conversation.setAstraConversationOpen(true)
      context.beginSend()
      const outcome = await context.run(this.uncertainRequest, () => {
        const current = context.getChat()
        if (current.messages.some(message => message.role === 'user' &&
          message.answerToBlockId === request.answer.blockId && message.content === content)) return
        current.addMessage({
          answerToBlockId: request.answer.blockId, id: context.createMessageId(), role: 'user', content, timestamp: new Date(),
        })
      }).catch((error: unknown) => {
        reportFailedAnswer(context, request.kind, { status: null, code: null, cause: error })
        throw error
      })
      if (outcome.kind === 'cancelled') return { ok: false, status: null }
      if (outcome.kind === 'failed') {
        const refusal = await this.handleFailure(outcome, context, request.kind)
        if (refusal) return refusal
      }
      const result: BlockAnswerResult = outcome.kind === 'final'
        ? { ok: true }
        : { ok: false, status: outcome.failure.status, code: outcome.failure.code }
      if (outcome.kind === 'final') {
        this.uncertainAnswer = null
        this.uncertainRequest = null
        if (recovery) await context.refreshProfile()
      }
      recordBlockAnswer(context.getChat(), request.answer.blockId, result,
        context.words.answered(content), context.words.closed, context.words.alreadyAnswered)
      return result
    } finally {
      this.inFlight = false
    }
  }
}
