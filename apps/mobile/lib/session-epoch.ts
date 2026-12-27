import { createSessionEpoch } from '@orbit/shared/utils/session-scope'

export const {
  getSessionEpoch,
  advanceSessionEpoch,
  getAccountGeneration,
  advanceAccountGeneration,
  subscribeToAccountGeneration,
} = createSessionEpoch()
