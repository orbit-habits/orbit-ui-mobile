'use client'

import { useMemo } from 'react'
import { formatAccountStorageKey } from '@orbit/shared/stores'
import { motionDurations, motionEasings } from '@orbit/shared/theme'
import type { Goal } from '@orbit/shared/types/goal'
import {
  GOAL_SEEN_PROGRESS_STORAGE_KEY, goalProgressSweepStart, parseGoalSeenProgress, recordGoalSeenProgress,
} from '@orbit/shared/utils/goal-seen-progress'
import { useAccountId } from '@/lib/account-scope'
import { mediaQueryMatches } from '@/lib/media-query'

const scale = (percentage: number) => `scaleX(${Math.max(0, Math.min(1, percentage / 100))})`

function changedGoals(account: string, goals: readonly Goal[]) {
  const pending = new Map<string, number>()
  const key = formatAccountStorageKey(GOAL_SEEN_PROGRESS_STORAGE_KEY, account)
  let previous
  try {
    previous = parseGoalSeenProgress(localStorage.getItem(key))
    localStorage.setItem(key, JSON.stringify(recordGoalSeenProgress(goals)))
  } catch {
    // WHY: Without a reliable snapshot, show the real value without a sweep. https://developer.mozilla.org/docs/Web/API/Window/localStorage
    return pending
  }
  for (const goal of goals) {
    const from = goalProgressSweepStart(previous, goal.id, goal.progressPercentage)
    if (from !== null) pending.set(goal.id, from)
  }
  return pending
}

function goalSweep(account: string | null, goals: readonly Goal[]) {
  let pending: Map<string, number> | undefined
  return (goal: Goal, fill: HTMLElement | null) => {
    if (!account || !fill) return
    pending ??= changedGoals(account, goals)
    const from = pending.get(goal.id)
    if (from === undefined) return
    pending.delete(goal.id)
    if (mediaQueryMatches('(prefers-reduced-motion: reduce)', true)) return
    const to = scale(goal.progressPercentage)
    if (scale(from) === to) return
    fill.animate(
      { transform: [scale(from), to] },
      { duration: motionDurations.slow, easing: `cubic-bezier(${motionEasings.enter.join(', ')})` },
    )
  }
}

/** Read the snapshot at the first committed row. A virtual row can mount later or more than once. */
export function useGoalSeenProgress(goals: readonly Goal[]) {
  const account = useAccountId()
  return useMemo(() => goalSweep(account, goals), [account, goals])
}
