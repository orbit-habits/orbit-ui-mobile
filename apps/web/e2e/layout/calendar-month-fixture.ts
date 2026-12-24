import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { calendarMonthResponseSchema } from '@orbit/shared/types/habit'

export const emptyCalendarMonth = calendarMonthResponseSchema.parse({ habits: [], logs: {} })

/** September 2026: two habits on the first days of the week of today (Friday, 4 September), one of them done on 2 and 3 September. */
export const calendarDotsMonth = calendarMonthResponseSchema.parse({
  habits: ['walk', 'read'].map((id) => makeHabitScheduleItem({ id, title: id === 'walk' ? 'Walk' : 'Read', children: [], hasSubHabits: false, dueDate: '2026-09-02', dueTime: id === 'walk' ? '08:00' : '21:00', scheduledDates: ['2026-09-02', '2026-09-03', '2026-09-04', '2026-09-08'] })),
  logs: {
    walk: ['2026-09-02', '2026-09-03'].map((date) => ({ id: `walk-${date}`, date, value: 1, createdAtUtc: `${date}T12:00:00Z` })),
    read: [{ id: 'read-2026-09-02', date: '2026-09-02', value: 1, createdAtUtc: '2026-09-02T12:00:00Z' }],
  },
})
