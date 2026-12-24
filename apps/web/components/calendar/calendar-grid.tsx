'use client'

import { useMemo, useState, type KeyboardEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  buildCalendarMonthModel,
  buildDayCellAccessibleName,
  calendarDayDot,
  formatWeekdayLabels,
  isCalendarDayLoggable,
  resolveDayCellOutcome,
  type CalendarMonthDay,
} from '@orbit/shared/utils'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { DayCellWords, ReadOnlyDayCellProps } from '@orbit/shared/contracts/dates'
import { useDateFormat } from '@/hooks/use-date-format'

interface CalendarGridProps {
  compact?: boolean
  currentMonth: Date
  dateRange?: { from: string; to: string }
  dayMap: Map<string, CalendarDayEntry[]>
  onSelectDay: (dateStr: string) => void
  selectedDateStr?: string | null
  weekStartsOn: 0 | 1
  todayKey: string
}

interface CalendarGridDayProps {
  cell: CalendarMonthDay
  onSelectDay: (dateStr: string) => void
  selected: boolean
  words: DayCellWords
  futureWord: string
  selectedWord: string
  label: string
  todayKey: string
  tabIndex: 0 | -1
  onKeyDown: (dateStr: string, event: KeyboardEvent<HTMLButtonElement>) => void
}

const DOT_CLASS = { now: 'k-now', done: '', none: 'k-none', next: 'k-next' } as const

function CalendarGridDay({ cell, onSelectDay, selected, words, futureWord, selectedWord, label, todayKey, tabIndex, onKeyDown }: Readonly<CalendarGridDayProps>) {
  if (!cell.isCurrentMonth) return <span aria-hidden="true" />
  const future = cell.dateStr > todayKey
  const writable = isCalendarDayLoggable(cell.dateStr, todayKey)
  const today = cell.dateStr === todayKey
  const selectedLabel = selected ? `${label}, ${selectedWord}` : label
  const dayCell: ReadOnlyDayCellProps = {
    day: cell.day, done: cell.completedCount, scheduled: cell.totalCount, today, selected, raised: writable,
    future, outsideMonth: false, label: selectedLabel, words,
  }
  const accessibleName = future ? `${selectedLabel}, ${futureWord}` : buildDayCellAccessibleName(dayCell, resolveDayCellOutcome(dayCell), !writable)
  const dot = calendarDayDot({ completed: cell.completedCount, total: cell.totalCount, today, future })
  return (
    <button
      type="button"
      tabIndex={tabIndex}
      aria-current={today ? 'date' : undefined}
      aria-label={accessibleName}
      aria-pressed={selected}
      data-calendar-date={cell.dateStr}
      data-selected={selected ? 'true' : undefined}
      data-testid={`calendar-day-select-${cell.dateStr}`}
      onKeyDown={(event) => onKeyDown(cell.dateStr, event)}
      onClick={() => onSelectDay(cell.dateStr)}
      className={`k-day ${DOT_CLASS[dot.kind]} data-[selected=true]:[&_b]:font-semibold data-[selected=true]:[&_b]:text-[var(--fg-1)]`}
    >
      <i data-scene={today ? undefined : 'day'} style={{ '--s': `${dot.size}px` } as React.CSSProperties}>{today ? <span aria-hidden="true" data-scene="day-now" className="k-seat" /> : null}</i>
      <b aria-hidden="true">{cell.day}</b>
    </button>
  )
}

function useMonthGridFocus(gridDays: CalendarMonthDay[], selectedDateStr: string | null, todayKey: string) {
  const monthDays = gridDays.filter((cell) => cell.isCurrentMonth)
  const firstDay = monthDays[0]!.dateStr
  const entryDate = monthDays.find((cell) => cell.dateStr === selectedDateStr)?.dateStr
    ?? monthDays.find((cell) => cell.dateStr === todayKey)?.dateStr
    ?? firstDay
  const selectionKey = `${firstDay}:${selectedDateStr}:${todayKey}`
  const [focus, setFocus] = useState({ selectionKey, dateStr: entryDate })
  if (focus.selectionKey !== selectionKey) setFocus({ selectionKey, dateStr: entryDate })
  const focusedDate = focus.selectionKey === selectionKey ? focus.dateStr : entryDate
  const moveTabStop = (dateStr: string) => setFocus({ selectionKey, dateStr })
  const onKeyDown = (dateStr: string, event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const index = gridDays.findIndex((cell) => cell.dateStr === dateStr)
    const steps: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - 7, ArrowDown: index + 7, Home: index - (index % 7), End: index + 6 - (index % 7) }
    const targetIndex = steps[event.key]
    if (targetIndex === undefined) return
    event.preventDefault()
    const firstIndex = gridDays.findIndex((cell) => cell.isCurrentMonth)
    const lastIndex = firstIndex + monthDays.length - 1
    const targetDate = gridDays[Math.max(firstIndex, Math.min(lastIndex, targetIndex))]!.dateStr
    moveTabStop(targetDate)
    event.currentTarget.closest('[role="grid"]')?.querySelector<HTMLButtonElement>(`[data-testid="calendar-day-select-${targetDate}"]`)?.focus()
  }
  return { focusedDate, moveTabStop, onKeyDown }
}

/** The month as a sky of points. The more of a day is done, the larger its point. */
export function CalendarGrid({ currentMonth, dateRange, dayMap, onSelectDay, selectedDateStr = null, weekStartsOn, todayKey }: Readonly<CalendarGridProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const { displayWeekdayDate, displayMonthYear } = useDateFormat()
  const weekdayLabels = useMemo(() => formatWeekdayLabels(locale, weekStartsOn), [locale, weekStartsOn])
  const { gridDays } = useMemo(() => buildCalendarMonthModel(currentMonth, dayMap, weekStartsOn, todayKey, dateRange), [currentMonth, dayMap, weekStartsOn, todayKey, dateRange])
  const { focusedDate, moveTabStop, onKeyDown } = useMonthGridFocus(gridDays, selectedDateStr, todayKey)
  const words: DayCellWords = {
    none: t('calendar.dayCell.none'), partial: t('calendar.dayCell.partial'), full: t('calendar.dayCell.full'), notScheduled: t('calendar.dayCell.notScheduled'),
    of: t('calendar.dayCell.of'), today: t('calendar.dayCell.today'), readOnly: t('calendar.dayCell.readOnly'),
  }
  return (
    <div role="grid" aria-label={displayMonthYear(currentMonth)} data-testid="calendar-grid" className="k-month">
      {weekdayLabels.map((label, index) => <small key={`${label}-${index}`} aria-hidden="true">{label}</small>)}
      {gridDays.map((cell) => (
        <CalendarGridDay
          key={cell.dateStr}
          cell={cell}
          onSelectDay={(dateStr) => { moveTabStop(dateStr); onSelectDay(dateStr) }}
          tabIndex={cell.dateStr === focusedDate ? 0 : -1}
          onKeyDown={onKeyDown}
          selected={cell.isCurrentMonth && cell.dateStr === selectedDateStr}
          words={words}
          futureWord={t('calendar.dayCell.future')}
          selectedWord={t('calendar.dayCell.selected')}
          label={displayWeekdayDate(cell.date, true)}
          todayKey={todayKey}
        />
      ))}
    </div>
  )
}
