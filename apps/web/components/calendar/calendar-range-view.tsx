'use client'

import { useLocale, useTranslations } from 'next-intl'
import { getDateTimeFormat, calendarDayShare, calendarRangeDayKey, calendarSnakePlace, formatCalendarSpanLong, type CalendarRangeModel } from '@orbit/shared/utils'
import { Calendar } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'

interface CalendarRangeViewProps {
  model: CalendarRangeModel
  rangeLabel: string
  todayKey: string
  onPick: () => void
  chosen: string | null
  onChoose: (dateStr: string) => void
}

/** Fourteen days as one path: seven days to the right and seven back. Orbit walks along it, day by day. */
export function CalendarRangeView({ model, rangeLabel, todayKey, onPick, chosen, onChoose }: Readonly<CalendarRangeViewProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const long = getDateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const dayKey = calendarRangeDayKey(model, chosen)
  return (
    <section aria-label={rangeLabel} data-testid="calendar-range-view">
      <div className="k-snake" style={{ marginTop: 48 }}>
        {model.days.map((day, index) => {
          const place = calendarSnakePlace(index)
          const share = calendarDayShare(day.completedCount, day.totalCount)
          const past = day.dateStr < todayKey
          const state = day.isToday ? 'k-now' : past && share !== null && share > 0 ? (share < 1 ? 'k-on k-part' : 'k-on') : ''
          return (
            <button key={day.dateStr} type="button" aria-pressed={day.dateStr === dayKey} aria-label={`${long.format(day.date)}, ${day.totalCount > 0 ? t('calendar.dayDetail.completionSummary', { done: day.completedCount, total: day.totalCount }) : t('calendar.dayDetail.nothingDue')}`}
              onClick={() => onChoose(day.dateStr)} style={{ '--c': place.column, '--r': place.row } as React.CSSProperties}>
              <i data-scene="snake-day" className={state} style={state === 'k-on k-part' ? { '--dot': 0.6 } as React.CSSProperties : undefined}><b>{day.day}</b></i>
            </button>
          )
        })}
      </div>
      <div style={{ height: 28 }} />
      {/* eslint-disable-next-line local/max-button-words -- the label is a date range, not an action */}
      <ListRow title={t('calendar.range.label', formatCalendarSpanLong(model.start, model.end, locale))} icon={<Calendar size={20} aria-hidden="true" />} textMode="label" chevron={false} onClick={onPick} />
    </section>
  )
}
