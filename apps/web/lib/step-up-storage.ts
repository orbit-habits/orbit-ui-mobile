import {
  createStepUpTimingRecord,
  createStepUpSessionState,
  getStepUpStorageKey,
  parseStepUpTimingRecord,
  type StepUpOperation,
  type StepUpTimingRecord,
} from '@orbit/shared/utils'

export const {
  bindStepUpStateToAccount,
  clearStepUpState,
  readApiKeyExpiryDraft,
  retainApiKeyExpiryDraft,
  rememberApiKeyCreationPermission,
  readPendingApiKeyPermission,
  clearPendingApiKeyPermission,
  markStepUpVerified,
  isStepUpVerified,
  hasApiKeyCreationGrant,
  consumeApiKeyCreationGrant,
  clearApiKeyCreationGrant,
} = createStepUpSessionState()

function persistStepUpTiming(
  record: StepUpTimingRecord,
  accountId: string | null,
): StepUpTimingRecord {
  if (accountId !== null && 'localStorage' in globalThis) {
    globalThis.localStorage.setItem(
      getStepUpStorageKey(record.operation, accountId),
      JSON.stringify(record),
    )
  }
  return record
}

export function readStepUpTiming(
  operation: StepUpOperation,
  accountId: string | null,
): StepUpTimingRecord | null {
  if (accountId === null) return null
  if (!('localStorage' in globalThis)) return null
  const record = parseStepUpTimingRecord(
    globalThis.localStorage.getItem(getStepUpStorageKey(operation, accountId)),
  )
  return record?.operation === operation ? record : null
}

export function beginStepUpChallenge(
  operation: StepUpOperation,
  accountId: string | null,
  sentAt = Date.now(),
): StepUpTimingRecord {
  const previous = readStepUpTiming(operation, accountId)
  const record = createStepUpTimingRecord(operation, sentAt, previous)
  return persistStepUpTiming(record, accountId)
}

/** Keeps the end of the wait that the API named, so a reload shows the same time left. */
export function markStepUpLocked(
  record: StepUpTimingRecord,
  accountId: string | null,
  retryAfterSeconds: number,
  now = Date.now(),
): StepUpTimingRecord {
  return persistStepUpTiming({ ...record, lockedUntil: now + retryAfterSeconds * 1000 }, accountId)
}

export function markStepUpExhausted(
  record: StepUpTimingRecord,
  accountId: string | null,
  exhaustedAt = Date.now(),
): StepUpTimingRecord {
  return persistStepUpTiming({ ...record, exhaustedAt }, accountId)
}

export function markStepUpAttemptFailed(
  record: StepUpTimingRecord,
  accountId: string | null,
): StepUpTimingRecord {
  return persistStepUpTiming(
    { ...record, failedAttempts: (record.failedAttempts ?? 0) + 1 },
    accountId,
  )
}

export function clearStepUpTiming(operation: StepUpOperation, accountId: string | null): void {
  if (accountId !== null && 'localStorage' in globalThis) {
    globalThis.localStorage.removeItem(getStepUpStorageKey(operation, accountId))
  }
}
