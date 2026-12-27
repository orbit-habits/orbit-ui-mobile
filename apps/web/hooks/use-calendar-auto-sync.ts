'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  calendarSyncSuggestionsSchema,
  createUseResetMutationForAccount,
  dismissCalendarSuggestionCallbacks,
  setCalendarAutoSyncCallbacks,
  settleRunCalendarSyncNow,
  visibleMutationForAccount,
} from '@orbit/shared/hooks'
import { calendarKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import {
  calendarAutoSyncResultSchema,
  calendarAutoSyncStateSchema,
  type CalendarAutoSyncResult,
  type CalendarAutoSyncState,
  type CalendarSyncSuggestion,
} from '@orbit/shared/types/calendar'
import { fetchJson } from '@/lib/api-fetch'
import { getQueryGcTime } from '@/lib/query-gc-time'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { getHeldAccountId } from '@/stores/auth-store'
import {
  dismissCalendarSuggestion as dismissCalendarSuggestionAction,
  runCalendarSyncNow as runCalendarSyncNowAction,
  setCalendarAutoSync as setCalendarAutoSyncAction,
} from '@/lib/actions/calendar'

interface CalendarQueryOptions {
  enabled?: boolean
}

interface CalendarAutoSyncQueryOptions extends CalendarQueryOptions {
  initialData?: CalendarAutoSyncState
}

const useResetMutationForAccount = createUseResetMutationForAccount({ useEffect, useAccountGeneration })

/** One read of the connection for each part that asks: the sync controls, and the events that need a connection first. */
export const calendarAutoSyncStateQuery = {
  queryKey: calendarKeys.autoSyncState(),
  queryFn: async () => calendarAutoSyncStateSchema.parse(await fetchJson<unknown>(API.calendar.autoSyncState)),
  staleTime: 30 * 1000,
}

export function useCalendarAutoSyncState(options?: CalendarAutoSyncQueryOptions) {
  return useQuery<CalendarAutoSyncState>({
    queryKey: calendarAutoSyncStateQuery.queryKey,
    queryFn: calendarAutoSyncStateQuery.queryFn,
    staleTime: calendarAutoSyncStateQuery.staleTime,
    enabled: options?.enabled ?? true,
    initialData: options?.initialData,
    initialDataUpdatedAt: options?.initialData ? 0 : undefined,
    gcTime: getQueryGcTime(5 * 60 * 1000),
    refetchOnWindowFocus: true,
  })
}

export function useCalendarSyncSuggestions(options?: CalendarQueryOptions) {
  return useQuery<CalendarSyncSuggestion[]>({
    queryKey: calendarKeys.syncSuggestions(),
    queryFn: async () => calendarSyncSuggestionsSchema.parse(await fetchJson<unknown>(API.calendar.autoSyncSuggestions)),
    enabled: options?.enabled ?? true,
    staleTime: 30 * 1000,
    gcTime: getQueryGcTime(5 * 60 * 1000),
    refetchOnWindowFocus: true,
  })
}

export function useSetCalendarAutoSync() {
  const queryClient = useQueryClient()
  const mutation = useMutation<void, Error, { enabled: boolean; accountGeneration: number; intendedAccountId: string | null }, {
    previous: CalendarAutoSyncState | undefined
    accountGeneration: number
  }>({
    mutationFn: async ({ enabled, accountGeneration, intendedAccountId }) => {
      if (accountGeneration !== getAccountGeneration()) return
      await setCalendarAutoSyncAction(enabled, accountIntentWithOrigin(intendedAccountId))
    },
    ...setCalendarAutoSyncCallbacks(queryClient, getAccountGeneration),
  })

  const accountGeneration = useResetMutationForAccount(mutation.reset)
  const [pendingGeneration, setPendingGeneration] = useState<number | null>(null)

  return {
    ...visibleMutationForAccount(mutation, pendingGeneration === accountGeneration),
    mutate: (variables: { enabled: boolean }, options?: Parameters<typeof mutation.mutate>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      mutation.mutate({ ...variables, accountGeneration: requestGeneration, intendedAccountId: getHeldAccountId() }, options)
    },
    mutateAsync: (variables: { enabled: boolean }, options?: Parameters<typeof mutation.mutateAsync>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      return mutation.mutateAsync({ ...variables, accountGeneration: requestGeneration, intendedAccountId: getHeldAccountId() }, options)
    },
  }
}

export function useRunCalendarSyncNow() {
  const queryClient = useQueryClient()
  const mutation = useMutation<CalendarAutoSyncResult, Error, { accountGeneration: number; intendedAccountId: string | null }>({
    mutationFn: async ({ accountGeneration, intendedAccountId }) => {
      if (accountGeneration !== getAccountGeneration()) throw new Error('Account changed')
      return calendarAutoSyncResultSchema.parse(await runCalendarSyncNowAction(accountIntentWithOrigin(intendedAccountId)))
    },
    onSettled: (_result, _error, { accountGeneration }) => {
      settleRunCalendarSyncNow(queryClient, getAccountGeneration, accountGeneration)
    },
  })

  const accountGeneration = useResetMutationForAccount(mutation.reset)
  const [pendingGeneration, setPendingGeneration] = useState<number | null>(null)

  return {
    ...visibleMutationForAccount(mutation, pendingGeneration === accountGeneration),
    mutate: (_variables?: void, options?: Parameters<typeof mutation.mutate>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      mutation.mutate({ accountGeneration: requestGeneration, intendedAccountId: getHeldAccountId() }, options)
    },
    mutateAsync: (_variables?: void, options?: Parameters<typeof mutation.mutateAsync>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      return mutation.mutateAsync({ accountGeneration: requestGeneration, intendedAccountId: getHeldAccountId() }, options)
    },
  }
}

export function useDismissCalendarSuggestion() {
  const queryClient = useQueryClient()
  const mutation = useMutation<void, Error, { id: string; accountGeneration: number; intendedAccountId: string | null }, {
    previous: CalendarSyncSuggestion[] | undefined
    accountGeneration: number
  }>({
    mutationFn: async ({ id, accountGeneration, intendedAccountId }) => {
      if (accountGeneration !== getAccountGeneration()) return
      await dismissCalendarSuggestionAction(id, accountIntentWithOrigin(intendedAccountId))
    },
    ...dismissCalendarSuggestionCallbacks(queryClient, getAccountGeneration),
  })

  const accountGeneration = useResetMutationForAccount(mutation.reset)
  const [pendingGeneration, setPendingGeneration] = useState<number | null>(null)

  return {
    ...visibleMutationForAccount(mutation, pendingGeneration === accountGeneration),
    mutate: (variables: { id: string }, options?: Parameters<typeof mutation.mutate>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      mutation.mutate({ ...variables, accountGeneration: requestGeneration, intendedAccountId: getHeldAccountId() }, options)
    },
    mutateAsync: (variables: { id: string }, options?: Parameters<typeof mutation.mutateAsync>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      return mutation.mutateAsync({ ...variables, accountGeneration: requestGeneration, intendedAccountId: getHeldAccountId() }, options)
    },
  }
}
