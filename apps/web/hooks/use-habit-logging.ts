'use client'

import { applyHabitLogSuccess,checkTodayCompletionAfterLog,rollbackHabitLogCalendars,rollbackOptimisticHabitLogsCache,settleHabitLogLists,writeOptimisticHabitLog } from '@orbit/shared/hooks'

import type { QueryClient, UseMutationOptions } from '@tanstack/react-query'
import type { LogHabitRequest } from '@orbit/shared'
import type { LogHabitResponse } from '@orbit/shared/types/habit'


import { checkCompletionAfterSkip } from '@orbit/shared/query/skip-completion'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { invalidateDerivedHabitLogQueries,habitKeys,goalKeys,gamificationKeys,profileKeys,applyCachedHabitSkip,rollbackCachedHabitSkip,rollbackDatedHabitLists,invalidateHabitDependents,clearCachedOptimisticSkip,restoreCachedHabitSkip,getTodayHabitListAfterRefetch,habitListMutationKey,showsAfterHabitLog } from '@orbit/shared/query'
import { findHabitInList,getAccountDay,normalizeHabits,buildChildrenIndex,getFriendlyErrorMessage } from '@orbit/shared/utils'
import { snapshotHabitLists,type HabitListSnapshots } from '@/lib/habit-mutation-helpers'
import type { CalendarMonthResponse } from '@orbit/shared/types/habit'
import type { HabitLog } from '@orbit/shared/types/calendar'
import type { Profile } from '@orbit/shared/types/profile'
import { logHabit as logHabitAction,skipHabit as skipHabitAction,undoSkipHabit as undoSkipHabitAction } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { heldAccountOf } from '@/lib/api-mutate'
import { isKeptCheckResult, keepCheck, keepsCheckAfter, KEPT_CHECK_ATTEMPT_MS, loadKeptCheckSender, notifyKeptChecks, readKeptChecks, sending, writeKeptChecks, type KeptCheck, type KeptCheckResult } from '@/lib/kept-checks'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { useAppToast } from '@/hooks/use-app-toast'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { captureHabitLogged } from '@/lib/posthog'
import { captureAccountIntent,reportAccountChanged } from '@/lib/client-action'


// WHY: the part that sends kept checks loads later and draws them with these, through this module, so webpack keeps the optimistic log code in one module of the first page, https://github.com/orbit-habits/orbit-tickets/issues/3160
export { optimisticHabitLogId, setOptimisticCalendarHabitLog } from '@orbit/shared/hooks'

export function useLogHabit() {
  const context = useLogHabitContext()
  const mutation = useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: (variables: HabitLogVariables, intendedAccountId) => keepAndSendCheck(context.queryClient, variables, intendedAccountId),

    onMutate: createLogHabitOnMutate(context),

    onError: createLogHabitOnError(context),

    onSuccess: createLogHabitOnSuccess(context),

    onSettled: createLogHabitOnSettled(context),
  })
  return { ...mutation, showToggle: (variables: HabitLogVariables) => { writeOptimisticHabitLog(context.queryClient, variables) } }
}

export function useSkipHabit() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const showUndoToast = useUndoToast()
  const { showError } = useAppToast()
  type UndoInput = { habitId: string; skipId: string; previousLists: HabitListSnapshots; occurrence: { date: string; postponed: boolean }; onUndo?: () => void; intent: ReturnType<typeof captureAccountIntent> }
  const undoSkip = useAccountScopedMutation<void, Error, UndoInput>({
    mutationKey: habitListMutationKey,
    mutationFn: (input, intendedAccountId) =>
      undoSkipHabitAction(input.habitId, input.skipId, intendedAccountId),
    onSuccess: (_result, { habitId, previousLists, occurrence, onUndo }) => {
      onUndo?.()
      restoreCachedHabitSkip(queryClient, previousLists, habitId, occurrence)
      invalidateHabitDependents(queryClient, habitId)
      void queryClient.invalidateQueries({ queryKey: goalKeys.lists() })
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    },
    onError: (error, input) => {
      showUndoToast(getFriendlyErrorMessage(error, t, 'undo.restoreFailed'), () => {
        if (!input.intent.stillCurrent()) { reportAccountChanged(); return }
        undoSkip.mutate(input)
      })
    },
  })

  return useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: async ({ habitId, date }: { habitId: string; date?: string; onUndo?: () => void }, intendedAccountId) => {
      const skipId = crypto.randomUUID()
      await skipHabitAction(habitId, { date, skipId }, intendedAccountId)
      return { skipId }
    },
    onMutate: async ({ habitId, date }) => {
      const account = captureAccountIntent()
      await queryClient.cancelQueries({ queryKey: habitKeys.lists() })
      if (!account.stillCurrent()) throw new Error('Account changed')
      const previousLists = snapshotHabitLists(queryClient)
      const previous = previousLists.flatMap(([, items]) => items ? [findHabitInList(items, habitId)] : [])
        .find((habit) => habit !== null)
      const skippedDate = date ?? getAccountDay(new Date(), queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone)
      applyCachedHabitSkip(queryClient, habitId, skippedDate)
      return { previousLists, skippedDate, postponed: previous?.frequencyUnit === null }
    },
    onSuccess: ({ skipId }, { habitId, onUndo }, context) => {
      const intent = captureAccountIntent()
      showUndoToast(t(context.postponed ? 'undo.habitPostponed' : 'undo.habitSkipped'), () => {
        if (!intent.stillCurrent()) { reportAccountChanged(); return }
        undoSkip.mutate({
          habitId, skipId, previousLists: context.previousLists,
          occurrence: { date: context.skippedDate, postponed: context.postponed }, onUndo, intent
        })
      })
    },
    onError: (error, { habitId }, context) => {
      if (context) rollbackCachedHabitSkip(queryClient, context.previousLists, habitId, context.skippedDate)
      showError(getFriendlyErrorMessage(error, t, 'undo.skipFailed'))
    },
    onSettled: (_result, error, { habitId }, context) => {
      if (error) return
      if (context) {
        clearCachedOptimisticSkip(queryClient, habitId, context.skippedDate)
        checkCompletionAfterSkip(queryClient, [{ habitId, date: context.skippedDate }],
          queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone, useUIStore.getState().checkAllDoneCelebration, context.previousLists)
      }
      invalidateHabitDependents(queryClient, habitId)
      void queryClient.invalidateQueries({ queryKey: goalKeys.lists() })
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    },
  })
}

function useLogHabitContext() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showError } = useAppToast()
  const { setStreakCelebration, showStreakMoment, checkAllDoneCelebration } = useUIStore.getState()
  return { queryClient, t, showError, setStreakCelebration, showStreakMoment, checkAllDoneCelebration }
}

type HabitLogVariables = { habitId: string; date?: string; takenAtUtc?: string; intent: 'log' | 'unlog' }


// WHY: the check is kept in this browser before the first attempt, so a page that closes before the answer still sends it, once, with the same key; with no connection, or behind an earlier change of its habit and day, it only waits. The first attempt goes out at once, so the press never waits for the part that sends again, https://github.com/orbit-habits/orbit-tickets/issues/3160
async function keepAndSendCheck(queryClient: QueryClient, { habitId, date, takenAtUtc, intent }: HabitLogVariables, intendedAccountId: string | null): Promise<LogHabitResponse | KeptCheckResult> {
  const firstBody = date || takenAtUtc ? { ...(date ? { date } : {}), ...(takenAtUtc ? { takenAtUtc } : {}) } : undefined
  const accountId = heldAccountOf(intendedAccountId)
  if (!accountId) return logHabitAction(habitId, firstBody, intendedAccountId)
  const offline = navigator.onLine === false
  const check: KeptCheck = {
    key: crypto.randomUUID(), habitId, intent, waited: offline, mayHaveArrived: false, madeAtUtc: new Date().toISOString(),
    date: date ?? getAccountDay(new Date(), queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone),
    ...(takenAtUtc ? { takenAtUtc } : {}),
  }
  if (keepCheck(accountId, check).cancelled) return { kept: 'cancelled' }
  if (offline || readKeptChecks(accountId).some((kept) => kept.key !== check.key && kept.habitId === habitId && kept.date === check.date)) {
    if (!offline) void loadKeptCheckSender().then((sender) => sender.flushKeptChecks(accountId), () => {
      // WHY: the check stays kept, and the part that sends it again loads at the return of the connection, https://github.com/orbit-habits/orbit-tickets/issues/3160
    })
    return { kept: 'waiting' }
  }
  return sendFirstAttempt(accountId, check, firstBody, intendedAccountId)
}

async function sendFirstAttempt(accountId: string, check: KeptCheck, firstBody: LogHabitRequest | undefined, intendedAccountId: string | null): Promise<LogHabitResponse | KeptCheckResult> {
  const forget = () => writeKeptChecks(accountId, readKeptChecks(accountId).filter((kept) => kept.key !== check.key))
  sending.set(check.key, Date.now())
  notifyKeptChecks()
  try {
    const response = await logHabitAction(check.habitId, firstBody, intendedAccountId, check.key, AbortSignal.timeout(KEPT_CHECK_ATTEMPT_MS))
    forget()
    return response
  } catch (error) {
    // WHY: a refusal puts the habit back at once, and only a check that waits needs the part that sends it again, so the press never waits for its load, https://github.com/orbit-habits/orbit-tickets/issues/3160
    if (!keepsCheckAfter(error)) {
      forget()
      throw error
    }
    void loadKeptCheckSender().then((sender) => sender.afterFirstAttempt(accountId, check, error), () => {
      // WHY: the check stays kept, and the part that sends it again loads at the return of the connection, https://github.com/orbit-habits/orbit-tickets/issues/3160
    })
    if (reportsAccountChanged(error)) throw error
    return { kept: 'waiting' }
  } finally {
    sending.delete(check.key)
    notifyKeptChecks()
  }
}

type HabitLogSnapshot = { occurrenceDate: string; optimisticLogId: string; previousLists: HabitListSnapshots; previousLogs: HabitLog[] | undefined; previousCalendars: readonly (readonly [readonly unknown[], CalendarMonthResponse | undefined])[]; hadPendingListRefetch: boolean; retryAllDoneDate: string | null }
type HabitLogOptions = UseMutationOptions<LogHabitResponse | KeptCheckResult, Error, HabitLogVariables, HabitLogSnapshot>

function createLogHabitOnMutate(context: ReturnType<typeof useLogHabitContext>) {
  const { queryClient } = context
  const callback: NonNullable<HabitLogOptions['onMutate']> = (variables) => {
    const hadPendingListRefetch = queryClient.isFetching({ queryKey: habitKeys.lists() }) > 0
    return { ...writeOptimisticHabitLog(queryClient, variables), hadPendingListRefetch, retryAllDoneDate: null as string | null }
  }
  return callback
}

function createLogHabitOnError(context: ReturnType<typeof useLogHabitContext>) {
  const { queryClient, t, showError } = context
  const callback: NonNullable<HabitLogOptions['onError']> = (error, variables, context) => {
    if (context) {
      rollbackDatedHabitLists(queryClient, context, variables)
      rollbackOptimisticHabitLogsCache(queryClient, context.previousLogs, variables.habitId, context.occurrenceDate)
      rollbackHabitLogCalendars(queryClient, context.previousCalendars, variables.habitId, context.occurrenceDate)
    }
    showError(getFriendlyErrorMessage(error, (key, values) => t(key, values), 'habits.detail.logError'), t('common.dismiss'))
  }
  return callback
}

function createLogHabitOnSuccess(context: ReturnType<typeof useLogHabitContext>) {
  const { queryClient, setStreakCelebration, showStreakMoment, checkAllDoneCelebration } = context
  const callback: NonNullable<HabitLogOptions['onSuccess']> = (response, variables, context: { occurrenceDate: string; hadPendingListRefetch: boolean; retryAllDoneDate: string | null } | undefined) => {
    if (isKeptCheckResult(response)) return
    captureHabitLogged()
    applyHabitLogSuccess(queryClient, response, variables, context, { setStreakCelebration, showStreakMoment,
      armMilestoneSharePrompt: useEngagementPromptStore.getState().armMilestoneSharePrompt,
    })

    const retryAllDoneDate = checkTodayCompletionAfterLog(queryClient, { ...variables, date: context?.occurrenceDate ?? variables.date },
      context?.hadPendingListRefetch ?? false, checkAllDoneCelebration)
    if (context) context.retryAllDoneDate = retryAllDoneDate
  }
  return callback
}

function createLogHabitOnSettled(context: ReturnType<typeof useLogHabitContext>) {
  const { queryClient, checkAllDoneCelebration } = context
  const callback: NonNullable<HabitLogOptions['onSettled']> = (response, error, { habitId }, context) => {
    if (error) return
    if (isKeptCheckResult(response) && response.kept !== 'settled') return
    const isShown = showsAfterHabitLog()
    invalidateDerivedHabitLogQueries(queryClient, isShown)
    invalidateHabitDependents(queryClient, habitId, false, isShown)
    const today = context?.retryAllDoneDate
    if (!today) {
      settleHabitLogLists(queryClient, habitId, context?.previousLists)
      return
    }
    void getTodayHabitListAfterRefetch(queryClient, today).then((habitsData) => {
      if (!habitsData) return
      const normalized = normalizeHabits(habitsData)
      checkAllDoneCelebration(normalized, buildChildrenIndex(normalized), today, queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone)
    })
  }
  return callback
}
