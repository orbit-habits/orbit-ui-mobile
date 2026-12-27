import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import {
  calendarSyncSuggestionsSchema,
  createUseResetMutationForAccount,
  dismissCalendarSuggestionCallbacks,
  setCalendarAutoSyncCallbacks,
  settleRunCalendarSyncNow,
  visibleMutationForAccount,
} from '@orbit/shared/hooks'
import { calendarKeys } from '@orbit/shared/query'
import {
  calendarAutoSyncResultSchema,
  calendarAutoSyncStateSchema,
  type CalendarAutoSyncResult,
  type CalendarAutoSyncState,
  type CalendarSyncSuggestion,
} from '@orbit/shared/types/calendar'
import { apiClient } from '@/lib/api-client'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useAccountGeneration } from '@/hooks/use-session-reset'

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
  queryFn: async () => calendarAutoSyncStateSchema.parse(await apiClient<unknown>(API.calendar.autoSyncState)),
  staleTime: 30_000,
}

export function useCalendarAutoSyncState(options?: CalendarAutoSyncQueryOptions) {
  return useQuery({
    queryKey: calendarAutoSyncStateQuery.queryKey,
    queryFn: calendarAutoSyncStateQuery.queryFn,
    staleTime: calendarAutoSyncStateQuery.staleTime,
    enabled: options?.enabled ?? true,
    initialData: options?.initialData,
    initialDataUpdatedAt: options?.initialData ? 0 : undefined,
    gcTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
  })
}

export function useCalendarSyncSuggestions(options?: CalendarQueryOptions) {
  return useQuery({
    queryKey: calendarKeys.syncSuggestions(),
    queryFn: async () => calendarSyncSuggestionsSchema.parse(await apiClient<unknown>(API.calendar.autoSyncSuggestions)),
    enabled: options?.enabled ?? true,
    staleTime: 30_000,
    gcTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
  })
}

export function useSetCalendarAutoSync() {
  const queryClient = useQueryClient()
  const mutation = useMutation<void, Error, { enabled: boolean; accountGeneration: number }, {
    previous: CalendarAutoSyncState | undefined
    accountGeneration: number
  }>({
    mutationFn: async ({ enabled, accountGeneration }) => {
      if (accountGeneration !== getAccountGeneration()) return
      await apiClient<unknown>(API.calendar.autoSync, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      })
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
      mutation.mutate({ ...variables, accountGeneration: requestGeneration }, options)
    },
    mutateAsync: (variables: { enabled: boolean }, options?: Parameters<typeof mutation.mutateAsync>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      return mutation.mutateAsync({ ...variables, accountGeneration: requestGeneration }, options)
    },
  }
}

export function useRunCalendarSyncNow() {
  const queryClient = useQueryClient()
  const mutation = useMutation<CalendarAutoSyncResult, Error, number>({
    mutationFn: async (accountGeneration) => {
      if (accountGeneration !== getAccountGeneration()) throw new Error('Account changed')
      return calendarAutoSyncResultSchema.parse(await apiClient<unknown>(API.calendar.autoSyncRun, { method: 'POST' }))
    },
    onSettled: (_result, _error, accountGeneration) => {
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
      mutation.mutate(requestGeneration, options)
    },
    mutateAsync: (_variables?: void, options?: Parameters<typeof mutation.mutateAsync>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      return mutation.mutateAsync(requestGeneration, options)
    },
  }
}

export function useDismissCalendarSuggestion() {
  const queryClient = useQueryClient()
  const mutation = useMutation<void, Error, { id: string; accountGeneration: number }, {
    previous: CalendarSyncSuggestion[] | undefined
    accountGeneration: number
  }>({
    mutationFn: async ({ id, accountGeneration }) => {
      if (accountGeneration !== getAccountGeneration()) return
      await apiClient<void>(API.calendar.autoSyncDismissSuggestion(id), { method: 'PUT' })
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
      mutation.mutate({ ...variables, accountGeneration: requestGeneration }, options)
    },
    mutateAsync: (variables: { id: string }, options?: Parameters<typeof mutation.mutateAsync>[1]) => {
      const requestGeneration = getAccountGeneration()
      setPendingGeneration(requestGeneration)
      return mutation.mutateAsync({ ...variables, accountGeneration: requestGeneration }, options)
    },
  }
}
