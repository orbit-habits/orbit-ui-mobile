import AsyncStorage from '@react-native-async-storage/async-storage'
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

async function persistStepUpTiming(
  record: StepUpTimingRecord,
  accountId: string | null,
): Promise<StepUpTimingRecord> {
  if (accountId !== null) {
    await AsyncStorage.setItem(
      getStepUpStorageKey(record.operation, accountId),
      JSON.stringify(record),
    )
  }
  return record
}

export async function readStepUpTiming(
  operation: StepUpOperation,
  accountId: string | null,
): Promise<StepUpTimingRecord | null> {
  if (accountId === null) return null
  const record = parseStepUpTimingRecord(
    await AsyncStorage.getItem(getStepUpStorageKey(operation, accountId)),
  )
  return record?.operation === operation ? record : null
}

export async function beginStepUpChallenge(
  operation: StepUpOperation,
  accountId: string | null,
  sentAt = Date.now(),
): Promise<StepUpTimingRecord> {
  const previous = await readStepUpTiming(operation, accountId)
  const record = createStepUpTimingRecord(operation, sentAt, previous)
  return persistStepUpTiming(record, accountId)
}

/** Keeps the end of the wait that the API named, so a new start of the app shows the same time left. */
export async function markStepUpLocked(
  record: StepUpTimingRecord,
  accountId: string | null,
  retryAfterSeconds: number,
  now = Date.now(),
): Promise<StepUpTimingRecord> {
  return persistStepUpTiming({ ...record, lockedUntil: now + retryAfterSeconds * 1000 }, accountId)
}

export async function markStepUpExhausted(
  record: StepUpTimingRecord,
  accountId: string | null,
  exhaustedAt = Date.now(),
): Promise<StepUpTimingRecord> {
  return persistStepUpTiming({ ...record, exhaustedAt }, accountId)
}

export async function markStepUpAttemptFailed(
  record: StepUpTimingRecord,
  accountId: string | null,
): Promise<StepUpTimingRecord> {
  return persistStepUpTiming(
    { ...record, failedAttempts: (record.failedAttempts ?? 0) + 1 },
    accountId,
  )
}

export async function clearStepUpTiming(
  operation: StepUpOperation,
  accountId: string | null,
): Promise<void> {
  if (accountId === null) return
  await AsyncStorage.removeItem(getStepUpStorageKey(operation, accountId))
}
