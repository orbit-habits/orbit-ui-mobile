import type { QueryClient } from '@tanstack/query-core'
import { z } from 'zod'
import { calendarKeys, notificationKeys } from '../query/keys'
import {
  calendarSyncSuggestionSchema,
  type CalendarAutoSyncState,
  type CalendarSyncSuggestion,
} from '../types/calendar'

export const calendarSyncSuggestionsSchema = z.array(calendarSyncSuggestionSchema)

export function createUseResetMutationForAccount({
  useEffect,
  useAccountGeneration,
}: {
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useAccountGeneration: () => number
}) {
  return function useResetMutationForAccount(reset: () => void): number {
    const accountGeneration = useAccountGeneration()
    useEffect(() => { reset() }, [accountGeneration, reset])
    return accountGeneration
  }
}

export function visibleMutationForAccount<TMutation extends object>(
  mutation: TMutation,
  isCurrentAccount: boolean,
): TMutation {
  if (isCurrentAccount) return mutation
  return {
    ...mutation,
    context: undefined,
    data: undefined,
    error: null,
    failureCount: 0,
    failureReason: null,
    isError: false,
    isIdle: true,
    isPaused: false,
    isPending: false,
    isSuccess: false,
    status: 'idle',
    submittedAt: 0,
    variables: undefined,
  }
}

export function setCalendarAutoSyncCallbacks(
  queryClient: QueryClient,
  getAccountGeneration: () => number,
) {
  return {
    onMutate: async ({ enabled, accountGeneration }: { enabled: boolean; accountGeneration: number }) => {
      await queryClient.cancelQueries({ queryKey: calendarKeys.autoSyncState() })
      if (getAccountGeneration() !== accountGeneration) {
        return { previous: undefined, accountGeneration }
      }
      const previous = queryClient.getQueryData<CalendarAutoSyncState>(calendarKeys.autoSyncState())
      if (previous) {
        queryClient.setQueryData<CalendarAutoSyncState>(calendarKeys.autoSyncState(), { ...previous, enabled })
      }
      return { previous, accountGeneration }
    },
    onError: (_err: Error, _vars: unknown, context: { previous: CalendarAutoSyncState | undefined; accountGeneration: number } | undefined) => {
      if (context?.accountGeneration === getAccountGeneration() && context.previous) {
        queryClient.setQueryData(calendarKeys.autoSyncState(), context.previous)
      }
    },
    onSettled: (_result: unknown, _error: Error | null, _vars: unknown, context: { accountGeneration: number } | undefined) => {
      if (context?.accountGeneration !== getAccountGeneration()) return
      void queryClient.invalidateQueries({ queryKey: calendarKeys.autoSyncState() })
    },
  }
}

export function settleRunCalendarSyncNow(
  queryClient: QueryClient,
  getAccountGeneration: () => number,
  accountGeneration: number,
): void {
  if (accountGeneration !== getAccountGeneration()) return
  void queryClient.invalidateQueries({ queryKey: calendarKeys.all })
  void queryClient.invalidateQueries({ queryKey: notificationKeys.all })
}

export function dismissCalendarSuggestionCallbacks(
  queryClient: QueryClient,
  getAccountGeneration: () => number,
) {
  return {
    onMutate: async ({ id, accountGeneration }: { id: string; accountGeneration: number }) => {
      await queryClient.cancelQueries({ queryKey: calendarKeys.syncSuggestions() })
      if (getAccountGeneration() !== accountGeneration) {
        return { previous: undefined, accountGeneration }
      }
      const previous = queryClient.getQueryData<CalendarSyncSuggestion[]>(calendarKeys.syncSuggestions())
      if (previous) {
        queryClient.setQueryData<CalendarSyncSuggestion[]>(
          calendarKeys.syncSuggestions(),
          previous.filter((suggestion) => suggestion.id !== id),
        )
      }
      return { previous, accountGeneration }
    },
    onError: (_err: Error, _vars: unknown, context: { previous: CalendarSyncSuggestion[] | undefined; accountGeneration: number } | undefined) => {
      if (context?.accountGeneration === getAccountGeneration() && context.previous) {
        queryClient.setQueryData(calendarKeys.syncSuggestions(), context.previous)
      }
    },
    onSettled: (_result: unknown, _error: Error | null, _vars: unknown, context: { accountGeneration: number } | undefined) => {
      if (context?.accountGeneration !== getAccountGeneration()) return
      void queryClient.invalidateQueries({ queryKey: calendarKeys.syncSuggestions() })
    },
  }
}
