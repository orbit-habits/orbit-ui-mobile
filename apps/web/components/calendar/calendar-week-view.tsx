'use client'

import type { Locale } from 'date-fns'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSlideDirection } from '@orbit/shared/utils'
import { CalendarSlide } from './calendar-slide'
import { CalendarTimeGrid, type TimeGridColumn } from './calendar-time-grid'

interface CalendarWeekViewProps {
  columns: ReadonlyArray<TimeGridColumn>
  dayMap: Map<string, CalendarDayEntry[]>
  slideDirection: CalendarSlideDirection | null
  isLoading?: boolean
  onSelectDay: (dateStr: string) => void
  displayTime: (time: string) => string
  dateFnsLocale: Locale
  allDayLabel: string
  nowLabel: string
  timeZone: string | null
}

/** Week view: a 7-column time grid with week-granularity navigation. */
export function CalendarWeekView({
  columns,
  dayMap,
  slideDirection,
  isLoading = false,
  onSelectDay,
  displayTime,
  dateFnsLocale,
  allDayLabel,
  nowLabel,
  timeZone,
}: Readonly<CalendarWeekViewProps>) {
  const weekKey = columns[0]?.dateStr ?? 'week'
  return (
    <CalendarSlide direction={slideDirection} stepKey={weekKey} className="flex min-h-0 flex-1 flex-col max-lg:min-h-[min(28rem,calc(100dvh-10rem))]">
      <CalendarTimeGrid
        key={weekKey}
        columns={columns}
        dayMap={dayMap}
        onSelectDay={onSelectDay}
        displayTime={displayTime}
        dateFnsLocale={dateFnsLocale}
        allDayLabel={allDayLabel}
        nowLabel={nowLabel}
        timeZone={timeZone}
        isLoading={isLoading}
      />
    </CalendarSlide>
  )
}
