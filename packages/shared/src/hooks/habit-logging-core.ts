import { hashKey, type QueryClient } from '@tanstack/query-core'
import type { HabitScheduleChild,HabitScheduleItem,CalendarMonthResponse,LogHabitResponse } from '../types/habit'
import type { Profile } from '../types/profile'
import type { Goal } from '../types/goal'
import type { GamificationProfile } from '../types/gamification'
import type { HabitLog } from '../types/calendar'
import type { UIStoreState } from '../stores/ui-store'
import { getMilestoneShareStreakKey } from '../stores/engagement-prompt-store'
import { isStreakCelebrationMilestone } from '../stores/celebration-queue'
import { applyLinkedGoalUpdates,buildSuccessfulLogPatch,findHabitInList,getAccountDay,optimisticPatchHabit,optimisticSetCalendarHabitLog,optimisticSetDatedCompletion,optimisticSetHabitLogs,rollbackOptimisticCalendarHabitLog,rollbackOptimisticHabitLogs } from '../utils'
import { checkTodayAllDoneOrDefer,refetchHabitLists,updateHabitListsForDate,habitKeys,profileKeys,gamificationKeys,goalKeys } from '../query'
import type { HabitListKey, HabitListSnapshots } from '../query'

export interface HabitLogVariables { habitId: string; date?: string; intent: 'log' | 'unlog' }

interface HabitLogEffects extends Pick<UIStoreState, 'setStreakCelebration' | 'showStreakMoment'> {
  armMilestoneSharePrompt: (key: NonNullable<ReturnType<typeof getMilestoneShareStreakKey>>) => void
  onStartedStreak?: () => void
}

export function applyHabitLogSuccess(queryClient: QueryClient, response: LogHabitResponse, variables: HabitLogVariables, context: { occurrenceDate: string } | undefined, { setStreakCelebration, showStreakMoment, armMilestoneSharePrompt, onStartedStreak }: HabitLogEffects): void {
    const loggedHabit = findHabitInList(
      queryClient
        .getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })
        .flatMap(([, items]) => items ?? []),
      variables.habitId,
    )
    const countsTowardStreak = loggedHabit !== null && !loggedHabit.isBadHabit
    if (context) settleLoggedRow(queryClient, response.logId, variables, context.occurrenceDate)

    showStreakMoment(
      response.currentStreak,
      response.previousStreak ?? undefined,
      { ...variables, date: context?.occurrenceDate ?? variables.date, timeZone: queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone, countsTowardStreak },
    )
    const startsStreak = countsTowardStreak
      && response.isFirstCompletionToday
      && response.currentStreak > 0
    const today = getAccountDay(new Date(), queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone)
    const isTodayLog = (context?.occurrenceDate ?? variables.date ?? today) === today
    if (startsStreak && isTodayLog && isStreakCelebrationMilestone(response.currentStreak)) {
      setStreakCelebration({ streak: response.currentStreak })
    }
    if (startsStreak) {
      queryClient.setQueryData<Profile>(profileKeys.detail(), (old) =>
        old ? { ...old, currentStreak: response.currentStreak } : old,
      )
      const milestoneShareKey = getMilestoneShareStreakKey(response.currentStreak)
      if (milestoneShareKey) {
        armMilestoneSharePrompt(milestoneShareKey)
      }
      onStartedStreak?.()
    }

    if (response.linkedGoalUpdates?.length) {
      queryClient.setQueriesData<Goal[]>(
        { queryKey: goalKeys.lists() },
        (old) => old ? applyLinkedGoalUpdates(old, response.linkedGoalUpdates!) : old,
      )
      void queryClient.invalidateQueries({ queryKey: goalKeys.lists() })
      response.linkedGoalUpdates.forEach(({ goalId }) => {
        void queryClient.invalidateQueries({ queryKey: goalKeys.detail(goalId) })
        void queryClient.invalidateQueries({ queryKey: goalKeys.metrics(goalId) })
      })
    }

    if (response.xpEarned || response.newAchievementIds?.length) {
      queryClient.setQueryData<GamificationProfile>(gamificationKeys.profile(), (old) => {
        if (!old) return old
        return { ...old, totalXp: old.totalXp + (response.xpEarned ?? 0) }
      })
    }
    if (variables.intent === 'unlog' || response.xpEarned || response.newAchievementIds?.length) {
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    }

    if (variables.intent === 'unlog' || response.isFirstCompletionToday || response.xpEarned || response.newAchievementIds?.length) {
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
    }

}

// WHY: Both intents write, so a screen that reads again on a new list time does that after the server answer. https://tanstack.com/query/v5/docs/reference/QueryClient#queryclientsetquerydata
function settleLoggedRow(queryClient: QueryClient, logId: string, { habitId, intent }: HabitLogVariables, date: string): void {
  updateHabitListsForDate(queryClient, date, (items) => {
    const habit = findHabitInList(items, habitId)
    if (!habit) return items
    const repeats = Boolean(habit.frequencyUnit)
    if (intent === 'unlog') return repeats && !habit.isFlexible ? optimisticPatchHabit(items, habitId, { dueDate: date }) : items
    return optimisticPatchHabit(items, habitId, {
      instances: habit.instances.map((instance) => instance.logId === optimisticHabitLogId(habitId, date) ? { ...instance, logId } : instance),
      ...(repeats ? { checklistItems: habit.checklistItems.map((item) => ({ ...item, isChecked: false })) } : {}),
    })
  })
}

function isChildOfBadHabit(habits: readonly (HabitScheduleItem | HabitScheduleChild)[], habitId: string): boolean {
  return habits.some((habit) => (habit.isBadHabit && habit.children.some((child) => child.id === habitId))
    || isChildOfBadHabit(habit.children, habitId))
}

function needsServerRow(habits: HabitScheduleItem[], habitId: string): boolean {
  const habit = findHabitInList(habits, habitId)
  if (!habit) return true
  const showsNextDue = Boolean(habit.frequencyUnit) && (habit.hasSubHabits || habit.children.length > 0)
  return habit.isFlexible || showsNextDue || Boolean('isOverdue' in habit && habit.isOverdue) || isChildOfBadHabit(habits, habitId)
}

/**
 * Marks the habit lists stale after a settled log, because the optimistic write already set the row. `previousLists` is the
 * `onMutate` snapshot. A list in it held data at the log, and the list read fence holds back its reads. Only a list with no
 * data at `onMutate` can read during the log and get the server row from before the write. At settle, every list that is not in
 * the snapshot and that has data, an enabled observer or a read in flight refetches. Every other list is marked stale and refetches on
 * its next view. A row that the server changes refetches every list: the server counts the completions of a flexible habit,
 * moves the due date that a repeating parent shows, clears an overdue state, and removes the slip of a bad parent.
 */
export function settleHabitLogLists(queryClient: QueryClient, habitId: string, previousLists: HabitListSnapshots | undefined): void {
  const lists = queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })
  const heldAtLog = new Set(previousLists?.filter(([, items]) => items !== undefined).map(([key]) => hashKey(key)))
  const readDuringLog = previousLists !== undefined && queryClient.getQueryCache().findAll({ queryKey: habitKeys.lists() })
    .some(query => !heldAtLog.has(query.queryHash)
      && (query.state.data !== undefined || query.isActive() || query.state.fetchStatus === 'fetching'))
  const habits = lists.flatMap(([, items]) => items ?? [])
  if (readDuringLog || needsServerRow(habits, habitId)) void refetchHabitLists(queryClient)
  else void queryClient.invalidateQueries({ queryKey: habitKeys.lists(), refetchType: 'none' })
}

/** Returns the day to recheck after the list refetch, when the complete Today list is not settled yet. */
export function checkTodayCompletionAfterLog(
  queryClient: QueryClient,
  variables: { habitId: string; date?: string; intent: 'log' | 'unlog' },
  hadPendingListRefetch: boolean,
  checkAllDoneCelebration: UIStoreState['checkAllDoneCelebration'],
): string | null {
  const timeZone = queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone
  const today = getAccountDay(new Date(), timeZone)
  if (variables.intent === 'unlog' || (variables.date && variables.date !== today)) return null
  updateHabitListsForDate(queryClient, today, (habits) => {
    const habit = findHabitInList(habits, variables.habitId)
    return habit ? optimisticPatchHabit(habits, variables.habitId, buildSuccessfulLogPatch(habit)) : habits
  })
  return checkTodayAllDoneOrDefer(queryClient, today, variables.date, hadPendingListRefetch,
    (...args) => checkAllDoneCelebration(...args, timeZone))
    ? today
    : null
}


/** The one owner of the optimistic log id, so every optimistic write and its rollback name the same entry. */
export function optimisticHabitLogId(habitId: string, date: string): string {
  return `optimistic-log:${habitId}:${date}`
}

export function setOptimisticCalendarHabitLog(queryClient: QueryClient, habitId: string, date: string, completed: boolean, createdAtUtc: string): void {
  queryClient.setQueriesData<CalendarMonthResponse>({ queryKey: habitKeys.calendarPrefix() }, old => old
    ? optimisticSetCalendarHabitLog(old, habitId, date, completed, optimisticHabitLogId(habitId, date), createdAtUtc) : old)
}

export function rollbackHabitLogCalendars(queryClient: QueryClient, previousCalendars: readonly (readonly [readonly unknown[], CalendarMonthResponse | undefined])[], habitId: string, date: string): void {
  for (const [key, previousCalendar] of previousCalendars) {
    if (!previousCalendar) continue
    queryClient.setQueryData<CalendarMonthResponse>(key, currentCalendar => currentCalendar
      ? rollbackOptimisticCalendarHabitLog(currentCalendar, previousCalendar, habitId, date, optimisticHabitLogId(habitId, date)) : currentCalendar)
  }
}

/** Writes one log intent to each cache that a screen reads. The result holds the snapshots that a rollback restores. */
export function writeOptimisticHabitLog(queryClient: QueryClient, { habitId, date, intent }: HabitLogVariables) {
  const occurrenceDate = date ?? getAccountDay(new Date(), queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone)
  void queryClient.cancelQueries({ queryKey: habitKeys.lists() })
  void queryClient.cancelQueries({ queryKey: habitKeys.calendarPrefix() })

  const previousLists: HabitListSnapshots = queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })
    .filter((entry): entry is [HabitListKey, HabitScheduleItem[] | undefined] => entry[0][0] === 'habits' && entry[0][1] === 'list')
  const previousCalendars = queryClient.getQueriesData<CalendarMonthResponse>({ queryKey: habitKeys.calendarPrefix() })
  const completed = intent === 'log'
  const createdAtUtc = new Date().toISOString()
  const previousLogs = setOptimisticHabitLogs(queryClient, habitId, occurrenceDate, completed, createdAtUtc)
  const optimisticLogId = optimisticHabitLogId(habitId, occurrenceDate)
  updateHabitListsForDate(queryClient, occurrenceDate, (items, range) => optimisticSetDatedCompletion(items, habitId, occurrenceDate, completed, optimisticLogId, range), { includeUnfiltered: !date })
  setOptimisticCalendarHabitLog(queryClient, habitId, occurrenceDate, completed, createdAtUtc)

  return { occurrenceDate, optimisticLogId, previousLists, previousLogs, previousCalendars }
}

/**
 * Writes the logs cache only when a screen can show the write: the logs are cached, or a mounted screen
 * still loads them and this is a log. Any other write later opens the detail screen on a one-day or empty
 * history instead of its loading state. Returns the snapshot that `rollbackOptimisticHabitLogsCache` restores.
 */
export function setOptimisticHabitLogs(queryClient: QueryClient, habitId: string, date: string, completed: boolean, createdAtUtc: string): HabitLog[] | undefined {
  const queryKey = habitKeys.logs(habitId)
  const previousLogs = queryClient.getQueryData<HabitLog[]>(queryKey)
  if (previousLogs === undefined && !(completed && queryClient.getQueryCache().find({ queryKey })?.isActive())) return undefined
  void queryClient.cancelQueries({ queryKey })
  queryClient.setQueryData<HabitLog[]>(queryKey, old =>
    optimisticSetHabitLogs(old ?? [], date, completed, optimisticHabitLogId(habitId, date), createdAtUtc))
  return previousLogs
}

export function rollbackOptimisticHabitLogsCache(queryClient: QueryClient, previousLogs: HabitLog[] | undefined, habitId: string, date: string): void {
  const queryKey = habitKeys.logs(habitId)
  const currentLogs = queryClient.getQueryData<HabitLog[]>(queryKey)
  const restoredLogs = rollbackOptimisticHabitLogs(currentLogs, previousLogs, date, optimisticHabitLogId(habitId, date))
  if (restoredLogs === undefined && currentLogs !== undefined) void queryClient.resetQueries({ queryKey, exact: true })
  else queryClient.setQueryData<HabitLog[]>(queryKey, restoredLogs)
}
