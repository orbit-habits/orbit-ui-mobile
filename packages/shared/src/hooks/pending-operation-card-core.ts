import type { AgentExecuteOperationResponse, AgentOperationResult } from '../types/ai'
import { astraNextActionSchema, type AstraNextAction } from '../types/astra-offer'
import { bulkCreateResponseSchema, partialBulkMutationSchema, type BulkCreateResponse, type PartialBulkMutation } from '../types/habit'

export type PendingOperationExecutionResult = {
  ok: boolean
  error?: string
  stale?: boolean
  response?: AgentExecuteOperationResponse
}

export type PreparedPendingOperationStepUp = {
  challengeId: string
  confirmationToken: string
}

export type PendingOperationStepUpPreparationResult =
  | { ok: true; challengeId: string; confirmationToken: string }
  | { ok: false; error?: string; stale?: boolean }

export type PendingOperationCardStatus = 'done' | 'failed' | undefined

export interface PendingOperationAuthorizationState {
  sourceId: string
  sourceFingerprint: string | null | undefined
  authorizationVersion: number
  confirmOpen: boolean
  preparedStepUp: PreparedPendingOperationStepUp | undefined
  closingStepUp: PreparedPendingOperationStepUp | undefined
  status: PendingOperationCardStatus
  completedOperation: AgentOperationResult | undefined
  completedNextAction?: AstraNextAction | null
  canRetry: boolean
  dismissed: boolean
}

export function createPendingOperationAuthorizationState(
  sourceId: string,
  sourceFingerprint: string | null | undefined,
  authorizationVersion = 0,
  settled?: Partial<Pick<PendingOperationAuthorizationState, 'status' | 'completedOperation' | 'completedNextAction' | 'canRetry' | 'dismissed'>>,
): PendingOperationAuthorizationState {
  return { sourceId, sourceFingerprint, authorizationVersion, confirmOpen: false, preparedStepUp: undefined, closingStepUp: undefined, status: settled?.status, completedOperation: settled?.completedOperation, completedNextAction: settled?.completedNextAction, canRetry: settled?.canRetry ?? false, dismissed: settled?.dismissed ?? false }
}

export function matchesPendingOperationAuthorization(
  current: Pick<PendingOperationAuthorizationState, 'sourceId' | 'sourceFingerprint' | 'authorizationVersion'>,
  sourceId: string,
  sourceFingerprint: string | null | undefined,
  authorizationVersion = 0,
): boolean {
  return current.sourceId === sourceId && current.sourceFingerprint === sourceFingerprint
    && current.authorizationVersion === authorizationVersion
}

export function reconcilePendingOperationAuthorizationState(
  current: PendingOperationAuthorizationState,
  sourceId: string,
  sourceFingerprint: string | null | undefined,
  authorizationVersion = 0,
): PendingOperationAuthorizationState {
  if (matchesPendingOperationAuthorization(current, sourceId, sourceFingerprint, authorizationVersion)) return current
  return {
    ...createPendingOperationAuthorizationState(sourceId, sourceFingerprint, authorizationVersion),
    closingStepUp: current.preparedStepUp ?? current.closingStepUp,
  }
}

export function getPendingOperationExecutionStatus(
  result: PendingOperationExecutionResult,
): Exclude<PendingOperationCardStatus, undefined> {
  const operation = result.response?.operation
  const hasFailedItems = getPendingOperationItemResults(operation)?.some((item) => item.status === 'Failed')
  return result.ok && operation?.status === 'Succeeded' && !hasFailedItems && !getPendingOperationPartialMutation(operation) ? 'done' : 'failed'
}

/** The execute response is not parsed on the clients, so the offer is checked here before a card keeps it. */
export function getPendingOperationExecutionNextAction(result: PendingOperationExecutionResult): AstraNextAction | null {
  if (getPendingOperationExecutionStatus(result) !== 'done') return null
  const parsed = astraNextActionSchema.nullish().safeParse(result.response?.nextAction)
  return parsed.success ? parsed.data ?? null : null
}

export function getPendingOperationPartialMutation(operation?: AgentOperationResult): PartialBulkMutation | undefined {
  const parsed = partialBulkMutationSchema.safeParse(operation?.payload)
  return parsed.success ? parsed.data : undefined
}

export function getCreatedApiKeySecret(operation?: AgentOperationResult): string | undefined {
  if (operation?.sourceName !== 'manage_api_keys' || operation.status !== 'Succeeded') return undefined
  const payload = operation.payload
  if (typeof payload !== 'object' || payload === null || !('key' in payload)) return undefined
  return typeof payload.key === 'string' && payload.key.length > 0 ? payload.key : undefined
}

export function redactCompletedOperationSecret(operation?: AgentOperationResult): AgentOperationResult | undefined {
  if (!operation || !getCreatedApiKeySecret(operation)) return operation
  const payload = { ...(operation.payload as Record<string, unknown>) }
  delete payload.key
  return { ...operation, payload }
}

export function reportsPendingOperationItemResults(operation?: AgentOperationResult): operation is AgentOperationResult {
  return operation?.sourceName === 'bulk_create_habits'
}

export function getPendingOperationItemResults(operation?: AgentOperationResult): BulkCreateResponse['results'] | undefined {
  if (!reportsPendingOperationItemResults(operation)) return undefined
  const parsed = bulkCreateResponseSchema.safeParse(operation.payload)
  return parsed.success ? parsed.data.results : undefined
}

export function getPendingOperationExecutionCanRetry(result: PendingOperationExecutionResult): boolean {
  const operation = result.response?.operation
  return !result.ok || (reportsPendingOperationItemResults(operation)
    && operation.status === 'Failed' && operation.payload == null)
}

export function getPreparedPendingOperationStepUp(
  result: PendingOperationStepUpPreparationResult,
): PreparedPendingOperationStepUp | undefined {
  return result.ok
    ? { challengeId: result.challengeId, confirmationToken: result.confirmationToken }
    : undefined
}

export function getPendingOperationVerificationResult(
  result: PendingOperationExecutionResult,
  genericError: string,
): { status: Exclude<PendingOperationCardStatus, undefined>; error?: never }
  | { status?: never; error: string } {
  return result.ok
    ? { status: getPendingOperationExecutionStatus(result) }
    : { error: result.error ?? genericError }
}

export function getPendingOperationCardPresentation(
  removesData: boolean,
  confirmationRequirement: string,
  busy: boolean,
  status: PendingOperationCardStatus,
  canRetry = false,
): { destructive: boolean; action: 'none' | 'stepUp' | 'buttons'; frameState: 'acting' | 'partiallyFailed' | 'resting' } {
  return {
    destructive: removesData,
    action: status === 'done' || (status === 'failed' && !canRetry) ? 'none' : confirmationRequirement === 'StepUp' ? 'stepUp' : 'buttons',
    frameState: busy ? 'acting' : status === 'failed' ? 'partiallyFailed' : 'resting',
  }
}
