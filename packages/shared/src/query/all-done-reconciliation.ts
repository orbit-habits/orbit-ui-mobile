import { partialMatchKey, type QueryClient } from '@tanstack/query-core'
import type { Profile } from '../types/profile'
import type { UIStoreState } from '../stores/ui-store'
import { buildChildrenIndex, normalizeHabits } from '../utils/habit-normalization'
import { getAccountDay } from '../utils/dates'
import { getPartialTodayHabitList } from './habit-cache'
import { habitKeys, profileKeys } from './keys'

/**
 * Takes the "day is done" banner away when a change to a habit list leaves a habit open today: a habit marked not done,
 * deleted, or added. A list that still loads says nothing yet, so the check waits for it.
 * Subscription: https://tanstack.com/query/latest/docs/reference/QueryCache#querycachesubscribe
 */
export function attachAllDoneReconciliation(
  queryClient: QueryClient,
  getState: () => Pick<UIStoreState, 'activeCelebration' | 'queuedCelebrations' | 'allDoneCelebratedDate' | 'reconcileAllDoneCelebration'>,
): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || !partialMatchKey((event.query as { queryKey: readonly unknown[] }).queryKey, habitKeys.all)) return
    if (queryClient.isFetching({ queryKey: habitKeys.lists() }) > 0) return
    const state = getState()
    const timeZone = queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone
    const today = getAccountDay(new Date(), timeZone)
    const shown = state.activeCelebration?.kind === 'all-done' || state.queuedCelebrations.some((item) => item.kind === 'all-done')
    if (!shown && state.allDoneCelebratedDate !== today) return
    const items = getPartialTodayHabitList(queryClient, today)
    if (!items) return
    const normalized = normalizeHabits(items)
    state.reconcileAllDoneCelebration(normalized, buildChildrenIndex(normalized), today, timeZone)
  })
}
