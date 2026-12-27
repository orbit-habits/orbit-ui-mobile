import { useCallback, useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { Goal } from '@orbit/shared/types/goal'
import {
  GOAL_SEEN_PROGRESS_STORAGE_KEY,
  goalProgressSweepStart,
  parseGoalSeenProgress,
  recordGoalSeenProgress,
  type GoalSeenProgress,
} from '@orbit/shared/utils/goal-seen-progress'
import { accountStorageKey } from '@/lib/account-storage-key'

function writeSeen(seen: GoalSeenProgress) {
  AsyncStorage.setItem(accountStorageKey(GOAL_SEEN_PROGRESS_STORAGE_KEY), JSON.stringify(seen)).catch(() => {
    // WHY: A lost write only changes where the ring sweep starts on the next visit: https://github.com/thomasluizon/orbit-tickets/issues/2704
  })
}

/**
 * The progress each goal showed on the last visit, for this account on this device. The read is async, so the list
 * waits for it (`ready`) before it mounts the rings: a ring that mounted first would never sweep. The list records
 * what it shows now after each change, and only after the read, so it never overwrites the last visit first.
 */
export function useGoalSeenProgress(goals: readonly Goal[], sweep: boolean) {
  const [seen, setSeen] = useState<GoalSeenProgress | null | undefined>(undefined)
  const [swept, setSwept] = useState<ReadonlySet<string>>(() => new Set())
  const markSwept = useCallback((goalId: string) => setSwept((current) => new Set(current).add(goalId)), [])
  useEffect(() => {
    let current = true
    void AsyncStorage.getItem(accountStorageKey(GOAL_SEEN_PROGRESS_STORAGE_KEY)).then(parseGoalSeenProgress, () => null).then((lastVisit) => {
      if (current) setSeen(lastVisit)
    })
    return () => { current = false }
  }, [])
  const loaded = seen !== undefined
  useEffect(() => {
    if (!loaded || goals.length === 0) return
    writeSeen(recordGoalSeenProgress(goals))
  }, [goals, loaded])
  return {
    ready: loaded,
    sweepFrom: (goal: Goal) => (sweep && seen && !swept.has(goal.id) ? goalProgressSweepStart(seen, goal.id, goal.progressPercentage) : null),
    markSwept,
  }
}
