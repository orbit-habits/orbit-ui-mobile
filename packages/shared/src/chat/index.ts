export const AI_MESSAGE_COUNTER_THRESHOLD = 2

export * from './composer-controls'
export { fittingWays } from './fitting-ways'
export * from './reply-state'
export * from './prompt-queue'
export { buildComposerChips, resolveComposerChipStatus, resolveComposerChipSurface, type ComposerChip, type ComposerChipState, type ComposerChipSurface } from './composer-chips'
export * from './action-chips'
export * from './client-context'
export * from './block-kinds'
export * from './habit-suggestions'
export * from './habit-ranking-core'
export * from './block-answer'
export * from './block-answer-submission'
export * from './answer-block-controller'
export * from './question-block-core'
export * from './stored-block-answer'
export * from './question-in-view'
export * from './final-message'
export * from './follow-ups'
export * from './message-actions'
export * from './message-bubble'
export * from './message-context'
export * from './message-operation-blocks'
export * from './band-outcomes'
export * from './pending-operation-card'
export * from './pending-operation-card-view'
export {
  createSharedPendingOperationCard,
  type SharedPendingOperationCardAdapterProps,
  type SharedPendingOperationCardProps,
  type SharedPendingOperationCardRenderers,
} from './shared-pending-operation-card-core'
export * from './pending-operation-item-groups'
export * from './pending-operation-message-state'
export * from './related-surfaces'
export type { ChatStreamCallbacks, ChatStreamOutcome } from './sse-stream'
export { ChatTurnReconciliation, getChatTurnFailure, needsNewChatTurn, type PreparedChatTurn, type ChatTurnOptions } from './stream-turn'
export * from './trace'
export * from './account-rows-core'
export * from './record-list-core'

export { CHAT_STREAM_IDLE_TIMEOUT_MS } from './stream-constants'

/**
 * Voice-input auto-stop tuning shared by both platforms. Recording stops on its own after
 * {@link VOICE_SILENCE_TIMEOUT_MS} of continuous silence, but only once speech has been
 * heard, so an early pause before the user starts talking never cuts the recording short.
 */
export const VOICE_SILENCE_TIMEOUT_MS = 2000
export const VOICE_LEVEL_POLL_MS = 150
export const VOICE_WEB_SPEECH_RMS_THRESHOLD = 0.025
export const VOICE_MOBILE_SPEECH_RMS_THRESHOLD = 0.025

const MAX_CHAT_IMAGE_SIZE_BYTES = 20 * 1024 * 1024

const CHAT_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

type ChatImageValidationError = 'type' | 'size'

interface ChatImageCandidate {
  mimeType?: string | null
  fileSize?: number | null
  name?: string | null
  uri?: string | null
}

function inferChatImageMimeType(value: string | null | undefined): string | null {
  if (!value) return null

  const normalized = value.trim().toLowerCase()
  if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg'
  if (normalized.endsWith('.png')) return 'image/png'
  if (normalized.endsWith('.webp')) return 'image/webp'
  return null
}

export function resolveChatImageMimeType(candidate: ChatImageCandidate): string | null {
  const normalizedMimeType = candidate.mimeType?.trim().toLowerCase()
  if (normalizedMimeType) return normalizedMimeType

  return inferChatImageMimeType(candidate.name) ?? inferChatImageMimeType(candidate.uri)
}

export const CHAT_IMAGE_OUTPUT = { maxWidth: 1024, quality: 0.7, backgroundColor: '#FFFFFF' } as const

export function getChatImageValidationError(
  candidate: ChatImageCandidate,
): ChatImageValidationError | null {
  const mimeType = resolveChatImageMimeType(candidate)
  if (!mimeType || !CHAT_IMAGE_MIME_TYPES.includes(mimeType as (typeof CHAT_IMAGE_MIME_TYPES)[number])) {
    return 'type'
  }

  if (typeof candidate.fileSize === 'number' && candidate.fileSize > MAX_CHAT_IMAGE_SIZE_BYTES) {
    return 'size'
  }

  return null
}

const MAX_CHAT_TEXT_FILE_SIZE_BYTES = 1024 * 1024

const CHAT_TEXT_FILE_EXTENSIONS = ['.csv', '.json', '.txt', '.md'] as const

export const CHAT_TEXT_FILE_WEB_ACCEPT =
  '.csv,.json,.txt,.md,text/csv,application/json,text/plain,text/markdown'

export const CHAT_TEXT_FILE_PICKER_MIME_TYPES = ['text/*', 'application/json'] as const

type ChatTextFileValidationError = 'type' | 'size'

interface ChatTextFileCandidate {
  name?: string | null
  uri?: string | null
  fileSize: number
}

function hasAllowedChatTextFileExtension(value: string | null | undefined): boolean {
  if (!value) return false

  const normalized = value.trim().toLowerCase()
  return CHAT_TEXT_FILE_EXTENSIONS.some((extension) => normalized.endsWith(extension))
}

export function getChatTextFileValidationError(
  candidate: ChatTextFileCandidate,
): ChatTextFileValidationError | null {
  const hasAllowedType =
    hasAllowedChatTextFileExtension(candidate.name) ||
    hasAllowedChatTextFileExtension(candidate.uri)
  if (!hasAllowedType) return 'type'

  if (candidate.fileSize > MAX_CHAT_TEXT_FILE_SIZE_BYTES) {
    return 'size'
  }

  return null
}

export function buildChatMessageWithFileContent(params: {
  message: string
  fileLabel: string
  fileContent: string
}): string {
  const trimmedMessage = params.message.trim()
  const fileBlock = `${params.fileLabel}\n${params.fileContent.trim()}`
  return trimmedMessage ? `${trimmedMessage}\n\n${fileBlock}` : fileBlock
}

export { stripChatDirectives, hasChatProse } from './message-prose'
export { getMetricsRows } from './metrics-card-core'
export type { MetricsRow } from './metrics-card-core'
export { getInsightPages } from './period-insight-core'
export type { InsightPage } from './period-insight-core'

export * from './habit-suggestion-controller'
export * from './habit-suggestion-view'
export * from './one-small-step-actions'
export { createUseAiOffer, canShowAiOffer, aiOfferDestination, type AiOfferProps, type AiOfferState } from './ai-offer'

export * from './conversation-history'
export * from './conversation-history-hook'
export * from './ai-plan'
export { EARLIER_LINKS, EARLIER_PROACTIVE_WRITE, EARLIER_USER_COLUMNS } from './server-value-aliases'
