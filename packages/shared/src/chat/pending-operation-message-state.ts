import type { AgentOperationResult, PendingAgentOperation } from '../types/ai'
import type { ChatMessage } from '../types/chat'
import type { AstraNextAction } from '../types/astra-offer'
import { getPendingOperationExecutionCanRetry, getPendingOperationExecutionNextAction, getPendingOperationExecutionStatus, redactCompletedOperationSecret, type PendingOperationExecutionResult } from '../hooks/pending-operation-card-core'

export interface PendingOperationMessageState {
  recordedOutcome?: 'approved' | 'edited' | 'expired'
  status?: 'done' | 'failed'
  completedOperation?: AgentOperationResult
  completedNextAction?: AstraNextAction | null
  canRetry?: boolean
  dismissed?: boolean
  rejected?: boolean
  stale?: boolean
  refreshUnavailable?: boolean
  editedItemIds?: string[]
  originalItemIds?: string[]
  operation?: PendingAgentOperation
}

export function pendingOperationExecutionPatch(result: PendingOperationExecutionResult): PendingOperationMessageState {
  return {
    status: getPendingOperationExecutionStatus(result),
    completedOperation: redactCompletedOperationSecret(result.response?.operation),
    completedNextAction: getPendingOperationExecutionNextAction(result) ?? undefined,
    canRetry: getPendingOperationExecutionCanRetry(result),
  }
}

export function updatePendingOperationMessage(
  message: ChatMessage,
  operationId: string,
  patch: PendingOperationMessageState,
): ChatMessage {
  return {
    ...message,
    pendingOperationStates: {
      ...message.pendingOperationStates,
      [operationId]: { ...message.pendingOperationStates?.[operationId], ...patch },
    },
  }
}

export function attachClarificationPreview(
  message: ChatMessage,
  clarificationOperationId: string,
  operation: PendingAgentOperation,
): ChatMessage {
  return {
    ...message,
    clarificationPreviews: { ...message.clarificationPreviews, [clarificationOperationId]: operation },
  }
}

/** A change waits for a yes while the last answer holds a proposal with no outcome yet. */
export function messageAwaitsAnswer(message: ChatMessage | undefined): boolean {
  if (message?.role !== 'ai') return false
  const states = message.pendingOperationStates
  const operations = [...(message.pendingOperations ?? []), ...Object.values(message.clarificationPreviews ?? {})]
  return operations.some((operation) => {
    const state = states?.[operation.id]
    return !state || !(state.status || state.rejected || state.dismissed || state.recordedOutcome || state.stale)
  })
}
