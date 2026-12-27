import { useQuery, useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import {
  calendarKeys,
  calendarSelectionMutationCallbacks,
  nextSelectedCalendarIds,
  readUserCalendarsOrEmpty,
  type SetSelectedCalendarsContext,
} from '@orbit/shared/query'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { apiClient } from '@/lib/api-client'

interface CalendarsQueryOptions {
  enabled?: boolean
}

/**
 * Loads the user's Google calendars, each flagged with whether Orbit currently
 * syncs it. Returns `[]` while disabled or empty so callers can render plainly.
 */
export function useCalendars(options?: CalendarsQueryOptions) {
  return useQuery({
    queryKey: calendarKeys.calendars(),
    queryFn: () => readUserCalendarsOrEmpty(() => apiClient<unknown>(API.calendar.calendars)),
    enabled: options?.enabled ?? true,
    staleTime: 30_000,
    gcTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
  })
}

/**
 * Persists which calendars Orbit syncs. Optimistically flips `isSynced` for the
 * toggled calendar in the cached list and rolls back if the request fails.
 */
export function useSetSelectedCalendars() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation<void, Error, { id: string; isSynced: boolean }, SetSelectedCalendarsContext>({
    mutationFn: async ({ id, isSynced }) => {
      const calendarIds = nextSelectedCalendarIds(queryClient, id, isSynced)
      await apiClient<unknown>(API.calendar.selectedCalendars, {
        method: 'PUT',
        body: JSON.stringify({ calendarIds }),
      })
    },
    ...calendarSelectionMutationCallbacks(queryClient),
  })
}
