'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  calendarKeys,
  calendarSelectionMutationCallbacks,
  nextSelectedCalendarIds,
  readUserCalendarsOrEmpty,
  type SetSelectedCalendarsContext,
} from '@orbit/shared/query'
import type { UserCalendar } from '@orbit/shared/types/calendar'
import {
  getUserCalendars as getUserCalendarsAction,
  setSelectedCalendars as setSelectedCalendarsAction,
} from '@/lib/actions/calendar'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { getQueryGcTime } from '@/lib/query-gc-time'

interface CalendarsQueryOptions {
  enabled?: boolean
}

/**
 * Loads the user's Google calendars, each flagged with whether Orbit currently
 * syncs it. Returns `[]` while disabled or empty so callers can render plainly.
 */
export function useCalendars(options?: CalendarsQueryOptions) {
  return useQuery<UserCalendar[]>({
    queryKey: calendarKeys.calendars(),
    queryFn: () => readUserCalendarsOrEmpty(getUserCalendarsAction),
    enabled: options?.enabled ?? true,
    staleTime: 30 * 1000,
    gcTime: getQueryGcTime(5 * 60 * 1000),
    refetchOnWindowFocus: true,
  })
}

/**
 * Persists which calendars Orbit syncs. Optimistically flips `isSynced` for the
 * toggled calendar in the cached list and rolls back if the request fails.
 */
export function useSetSelectedCalendars() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation<
    void,
    Error,
    { id: string; isSynced: boolean },
    SetSelectedCalendarsContext
  >({
    mutationFn: async ({ id, isSynced }, intendedAccountId) => {
      await setSelectedCalendarsAction(nextSelectedCalendarIds(queryClient, id, isSynced), intendedAccountId)
    },
    ...calendarSelectionMutationCallbacks(queryClient),
  })
}
