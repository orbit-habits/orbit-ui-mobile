'use client'

import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { calendarDayShare, calendarEntryOutcome, calendarSnakePlace, formatCalendarDayTitle, formatCalendarSpanLong, orderCalendarDayEntries, type CalendarRangeModel } from '@orbit/shared/utils'
import { CalendarHabitRow } from './calendar-habit-row'
import { Calendar } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { VirtualRows } from '@/components/ui/virtual-rows'
import { useOpenHabit } from '@/hooks/use-open-habit'

const ROW_HEIGHT = 58
const rowHeight = () => ROW_HEIGHT

interface CalendarRangeViewProps {
  model: CalendarRangeModel
  rangeLabel: string
  dayMap: Map<string, CalendarDayEntry[]>
  todayKey: string
  displayTime: (time: string) => string
  onPick: () => void
  chosen: string | null
  onChoose: (dateStr: string) => void
  showDay: boolean
}

export function rangeDayKey(model: CalendarRangeViewProps['model'], chosen: string | null): string {
  return chosen && model.days.some((day) => day.dateStr === chosen) ? chosen : (model.days.find((day) => day.isToday)?.dateStr ?? model.days[0]?.dateStr ?? '')
}

/** The habits of the chosen day of the path. */
export function CalendarRangeDay({ model, dayMap, todayKey, displayTime, chosen }: Readonly<Pick<CalendarRangeViewProps, 'model' | 'dayMap' | 'todayKey' | 'displayTime' | 'chosen'>>) {
  const t = useTranslations()
  const locale = useLocale()
  const openHabit = useOpenHabit()
  const dayKey = rangeDayKey(model, chosen)
  const entries = dayMap.get(dayKey)
  const rows = useMemo(() => orderCalendarDayEntries(entries ?? []).map((entry) => ({ key: `${dayKey}:${entry.habitId}`, entry })), [entries, dayKey])
  const heading = formatCalendarDayTitle(dayKey, locale, todayKey, (date) => t('dates.todayWithDate', { date }))
  return (
    <>
      <p className="k-where">{heading}</p>
      <div className="k-list">
        <VirtualRows still rows={rows} estimate={rowHeight} renderRow={({ entry }) => {
          const outcome = calendarEntryOutcome(entry)
          return <CalendarHabitRow title={entry.title} emoji={entry.emoji} meta={entry.dueTime ? displayTime(entry.dueTime) : ''} checked={entry.status === 'completed'} bad={outcome.status === 'bad'} statusLabel={t(outcome.labelKey)} onOpen={() => openHabit(entry.habitId, dayKey)} />
        }} />
      </div>
      {rows.length === 0 ? <p className="k-cap">{t('calendar.agenda.empty')}</p> : null}
    </>
  )
}

/** Fourteen days as one path: seven days to the right and seven back. Orbit walks along it, day by day. */
export function CalendarRangeView({ model, rangeLabel, dayMap, todayKey, displayTime, onPick, chosen, onChoose, showDay }: Readonly<CalendarRangeViewProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const dayKey = rangeDayKey(model, chosen)
  return (
    <section aria-label={rangeLabel} data-testid="calendar-range-view">
      <div className="k-snake" style={{ marginTop: 48 }}>
        {model.days.map((day, index) => {
          const place = calendarSnakePlace(index)
          const share = calendarDayShare(day.completedCount, day.totalCount)
          const past = day.dateStr < todayKey
          const state = day.isToday ? 'k-now' : past && share !== null && share > 0 ? (share < 1 ? 'k-on k-part' : 'k-on') : ''
          return (
            <button key={day.dateStr} type="button" aria-pressed={day.dateStr === dayKey} aria-label={new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(day.date)}
              onClick={() => onChoose(day.dateStr)} style={{ display: 'contents' }}>
              <i data-scene="snake-day" className={state} style={{ '--c': place.column, '--r': place.row, ...(state === 'k-on k-part' ? { '--dot': 0.6 } : {}) } as React.CSSProperties}><b>{day.day}</b></i>
            </button>
          )
        })}
      </div>
      <div style={{ height: 28 }} />
      {/* eslint-disable-next-line local/max-button-words -- the label is a date range, not an action */}
      <ListRow title={t('calendar.range.label', formatCalendarSpanLong(model.start, model.end, locale))} icon={<Calendar size={20} aria-hidden="true" />} textMode="label" chevron={false} onClick={onPick} />
      {showDay ? <CalendarRangeDay model={model} dayMap={dayMap} todayKey={todayKey} displayTime={displayTime} chosen={chosen} /> : null}
    </section>
  )
}
