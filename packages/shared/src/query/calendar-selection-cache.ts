import type { QueryClient } from '@tanstack/query-core'
import { userCalendarsSchema, type UserCalendar } from '../types/calendar'
import { isCalendarSyncNotConnectedMessage } from '../utils/calendar-sync'
import { calendarKeys } from './keys'

export interface SetSelectedCalendarsContext {
  previous: UserCalendar[] | undefined
}

export async function readUserCalendarsOrEmpty(load: () => Promise<unknown>): Promise<UserCalendar[]> {
  try {
    return userCalendarsSchema.parse(await load())
  } catch (error) {
    if (error instanceof Error && isCalendarSyncNotConnectedMessage(error.message.toLowerCase())) {
      return []
    }
    throw error
  }
}

export function nextSelectedCalendarIds(queryClient: QueryClient, id: string, isSynced: boolean): string[] {
  const current = queryClient.getQueryData<UserCalendar[]>(calendarKeys.calendars()) ?? []
  return current.flatMap((calendar) => {
    const synced = calendar.id === id ? isSynced : calendar.isSynced
    return synced ? [calendar.id] : []
  })
}

export function calendarSelectionMutationCallbacks(queryClient: QueryClient) {
  return {
    onMutate: async ({ id, isSynced }: { id: string; isSynced: boolean }): Promise<SetSelectedCalendarsContext> => {
      await queryClient.cancelQueries({ queryKey: calendarKeys.calendars() })
      const previous = queryClient.getQueryData<UserCalendar[]>(calendarKeys.calendars())
      if (previous) {
        queryClient.setQueryData<UserCalendar[]>(
          calendarKeys.calendars(),
          previous.map((calendar) => (calendar.id === id ? { ...calendar, isSynced } : calendar)),
        )
      }
      return { previous }
    },
    onError: (_err: Error, _vars: { id: string; isSynced: boolean }, context: SetSelectedCalendarsContext | undefined) => {
      if (context?.previous) {
        queryClient.setQueryData(calendarKeys.calendars(), context.previous)
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: calendarKeys.all })
    },
  }
}
