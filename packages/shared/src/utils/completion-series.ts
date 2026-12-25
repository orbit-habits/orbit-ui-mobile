import { getDateTimeFormat } from './intl-format-cache'
import type { BarChartPoint } from '../contracts/display'
import type { CompletionSeries } from '../types/gamification'

export function localCalendarDate(dateOnly: string): Date {
  return new Date(Number(dateOnly.slice(0, 4)), Number(dateOnly.slice(5, 7)) - 1, Number(dateOnly.slice(8, 10)))
}

export function mapCompletionSeries(series: CompletionSeries, locale: string): readonly BarChartPoint[] {
  const formatter = getDateTimeFormat(locale, { day: 'numeric', month: 'short' })
  const readoutFormatter = getDateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' })
  return series.points.map((point) => ({
    startDate: point.startDate,
    endDate: point.endDate,
    readoutDateLabel: point.startDate === point.endDate
      ? readoutFormatter.format(localCalendarDate(point.startDate))
      : `${readoutFormatter.format(localCalendarDate(point.startDate))} - ${readoutFormatter.format(localCalendarDate(point.endDate))}`,
    dateLabel: point.startDate === point.endDate
      ? formatter.format(localCalendarDate(point.startDate))
      : `${formatter.format(localCalendarDate(point.startDate))} - ${formatter.format(localCalendarDate(point.endDate))}`,
    rate: point.completionRate,
    scheduled: point.scheduled,
    completed: point.completed,
  }))
}
