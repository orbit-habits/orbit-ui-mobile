import type { QueryClient } from '@tanstack/query-core'
import type { CalendarAutoSyncState } from '../types/calendar'
import { calendarKeys } from './keys'
import { isServerBusy } from './retry'

/**
 * The connection state that the calendar events need first, or null when it cannot be read. A busy server ends the read
 * with its error: this read already waited through its own retries, so the events do not wait once more.
 */
export async function readCalendarConnection(
  queryClient: QueryClient,
  query: { queryKey: ReturnType<typeof calendarKeys.autoSyncState>; queryFn: () => Promise<CalendarAutoSyncState>; staleTime: number },
): Promise<CalendarAutoSyncState | null> {
  try {
    return await queryClient.fetchQuery(query)
  } catch (error) {
    if (isServerBusy(error)) throw error
    return null
  }
}

/** True when the events failed with the error of the connection read, whose retries are already spent. */
export function isCalendarConnectionError(queryClient: QueryClient, error: unknown): boolean {
  return error === queryClient.getQueryState(calendarKeys.autoSyncState())?.error
}
