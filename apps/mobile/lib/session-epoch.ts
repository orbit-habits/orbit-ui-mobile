import { createSessionEpoch } from '@orbit/shared/utils/session-scope'

/** Mobile session epoch and account generation counters. */
export const {
  getSessionEpoch,
  advanceSessionEpoch,
  getAccountGeneration,
  advanceAccountGeneration,
  subscribeToAccountGeneration,
} = createSessionEpoch()
