import { addDays } from 'date-fns'
import type { CalendarPeriodNavigation } from './calendar-navigation'
import { formatAPIDate, parseAPIDate } from './dates'

export const DATE_SWIPE_EDGE = 24
export const DATE_DRAG_START = 8

interface CalendarSwipeState {
  dayPageOpen: boolean
  selectedDay: string
  setSelectedDay: (date: string) => void
  prevMonth: () => void
  nextMonth: () => void
}

export function calendarSwipeActions(state: CalendarSwipeState, period?: CalendarPeriodNavigation): { onPrevious: () => void; onNext: (() => void) | undefined } {
  if (state.dayPageOpen) {
    const move = (days: number) => state.setSelectedDay(formatAPIDate(addDays(parseAPIDate(state.selectedDay), days)))
    return { onPrevious: () => move(-1), onNext: () => move(1) }
  }
  if (period) return { onPrevious: period.onPrevious, onNext: period.nextDisabled ? undefined : period.onNext }
  return { onPrevious: state.prevMonth, onNext: state.nextMonth }
}
