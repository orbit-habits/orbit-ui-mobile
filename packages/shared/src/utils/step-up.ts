import { buildAccountScopedStorageKey } from './account-scoped-storage'
import { markGuidedFlowCompleted, type GuidedFlowId } from './guided-flow-events'

export const STEP_UP_CODE_LENGTH = 6
export const STEP_UP_CHALLENGE_DURATION_MS = 10 * 60 * 1000
export const STEP_UP_RESEND_COOLDOWN_MS = 60 * 1000
export const STEP_UP_ATTEMPT_WINDOW_MS = 15 * 60 * 1000

export type StepUpOperation = 'delete' | 'keys'

export interface GuidedStepUpChallengeState {
  kind: 'challenge'
  checking: boolean
  code: string
  /** Set by a short submit. Absent, a field error takes the focus. */
  codeFocusRequest: number | undefined
  cooldownSeconds: number
  email: string
  expired: boolean
  onCancel: () => void
  onCodeChange: (value: string) => void
  onConfirm: () => void
  onResend: () => void
  otpError?: string
  requestError: string | null
  requesting: boolean
}

export type GuidedStepUpState =
  | GuidedStepUpChallengeState
  | { kind: 'exhausted'; backLabel: string; lockSeconds: number | null; onBack: () => void }
  | {
      kind: 'success'
      /** The instant the server set. The title shows it as a numeric date: the long date takes a third line at 320. */
      scheduledAt: string | null
      deletionDate: string
      showProNotice: boolean
      onSignOut: () => void
    }

/** Deleting an account asks three questions: the warning, the code request and the code. */
export const DELETE_ACCOUNT_FLOW_STEP_COUNT = 3

/**
 * The place of the code question in the flow that asked for it. Deleting an account asks the code as its last
 * question. An API key asks for the code on its own, before or during its own questions.
 */
export function getStepUpFlowProgress(operation: StepUpOperation): { flow: GuidedFlowId; position: number; total: number } {
  if (operation === 'delete') return { flow: 'delete_account', position: DELETE_ACCOUNT_FLOW_STEP_COUNT, total: DELETE_ACCOUNT_FLOW_STEP_COUNT }
  return { flow: 'api_key_create', position: 1, total: 1 }
}

/** A verified code hands the person back to the flow that asked for it, so the code question is not reported as a flow the person left. */
export function markStepUpFlowContinued(operation: StepUpOperation): void {
  markGuidedFlowCompleted(getStepUpFlowProgress(operation).flow)
}

const STEP_UP_STORAGE_PREFIX = 'orbit.step-up'

/**
 * Names the timing record after the account that asked for the code.
 */
export function getStepUpStorageKey(operation: StepUpOperation, accountId: string): string {
  return buildAccountScopedStorageKey(`${STEP_UP_STORAGE_PREFIX}.${operation}`, accountId)
}

export interface StepUpTimingRecord {
  operation: StepUpOperation
  sentAt: number
  failedAttempts?: number
  exhaustedAt?: number
}

export function createStepUpTimingRecord(
  operation: StepUpOperation,
  sentAt: number,
  previous: StepUpTimingRecord | null,
): StepUpTimingRecord {
  const exhaustedAt = previous?.exhaustedAt
  return {
    operation,
    sentAt,
    ...(exhaustedAt !== undefined && sentAt < exhaustedAt + STEP_UP_ATTEMPT_WINDOW_MS
      ? { exhaustedAt }
      : {}),
  }
}

export type StepUpPhase =
  | 'challenge'
  | 'checking'
  | 'wrong'
  | 'expired'
  | 'exhausted'
  | 'deactivated'

export function isStepUpOperation(value: string | null | undefined): value is StepUpOperation {
  return value === 'delete' || value === 'keys'
}

export function parseStepUpTimingRecord(value: string | null): StepUpTimingRecord | null {
  if (!value) return null

  try {
    const parsed = JSON.parse(value) as Record<string, unknown>
    const operation = typeof parsed.operation === 'string' ? parsed.operation : null
    if (!isStepUpOperation(operation)) {
      return null
    }
    if (typeof parsed.sentAt !== 'number' || !Number.isFinite(parsed.sentAt)) {
      return null
    }
    if (
      parsed.failedAttempts !== undefined &&
      (typeof parsed.failedAttempts !== 'number' ||
        !Number.isInteger(parsed.failedAttempts) ||
        parsed.failedAttempts < 0)
    ) {
      return null
    }
    if (
      parsed.exhaustedAt !== undefined &&
      (typeof parsed.exhaustedAt !== 'number' || !Number.isFinite(parsed.exhaustedAt))
    ) {
      return null
    }

    return {
      operation,
      sentAt: parsed.sentAt,
      ...(typeof parsed.failedAttempts === 'number'
        ? { failedAttempts: parsed.failedAttempts }
        : {}),
      ...(typeof parsed.exhaustedAt === 'number'
        ? { exhaustedAt: parsed.exhaustedAt }
        : {}),
    }
  } catch {
    return null
  }
}

export function getStepUpPhaseFromTiming(
  record: StepUpTimingRecord,
  now: number,
): StepUpPhase {
  if (
    record.exhaustedAt !== undefined &&
    now < record.exhaustedAt + STEP_UP_ATTEMPT_WINDOW_MS
  ) {
    return 'exhausted'
  }
  if (now >= record.sentAt + STEP_UP_CHALLENGE_DURATION_MS) {
    return 'expired'
  }
  return 'challenge'
}

export function getStepUpCooldownSeconds(record: StepUpTimingRecord, now: number): number {
  return Math.max(
    0,
    Math.ceil((record.sentAt + STEP_UP_RESEND_COOLDOWN_MS - now) / 1000),
  )
}

export function getStepUpLockSeconds(record: StepUpTimingRecord, now: number): number | null {
  if (record.exhaustedAt === undefined) return null
  return Math.max(
    0,
    Math.ceil((record.exhaustedAt + STEP_UP_ATTEMPT_WINDOW_MS - now) / 1000),
  )
}

export function formatStepUpCountdown(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safeSeconds / 60)
  const seconds = String(safeSeconds % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
}

export function extractStepUpAttemptsRemaining(message: string | undefined): number | null {
  if (!message) return null
  const match = /remaining attempts:\s*(\d+)\s*$/i.exec(message.trim())
  if (!match) return null
  const value = Number(match[1])
  return Number.isInteger(value) && value >= 0 ? value : null
}
