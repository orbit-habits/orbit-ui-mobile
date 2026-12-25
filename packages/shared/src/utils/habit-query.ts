import type { HabitsFilter } from '../types/habit'
import { getAccountDateTime, millisecondsUntilChange, millisecondsUntilMinute } from './dates'

type DailySummaryTimeBucket = 'morning' | 'afternoon' | 'evening' | 'night'

export function buildHabitQueryString(filters: HabitsFilter): string {
  const params = new URLSearchParams()
  if (filters.dateFrom) params.append('dateFrom', filters.dateFrom)
  if (filters.dateTo) params.append('dateTo', filters.dateTo)
  if (filters.includeOverdue) params.append('includeOverdue', 'true')
  if (filters.isGeneral) params.append('isGeneral', 'true')
  if (filters.includeGeneral) params.append('includeGeneral', 'true')
  if (filters.search) params.append('search', filters.search)
  if (filters.isCompleted !== undefined) params.append('isCompleted', String(filters.isCompleted))
  if (filters.frequencyUnit) params.append('frequencyUnit', filters.frequencyUnit)

  if (filters.tagIds?.length) {
    for (const tagId of filters.tagIds) {
      params.append('tagIds', tagId)
    }
  }

  if (filters.page) params.append('page', String(filters.page))
  if (filters.pageSize) params.append('pageSize', String(filters.pageSize))

  return params.toString()
}

export function buildUrlWithQuery(base: string, queryString: string): string {
  return queryString ? `${base}?${queryString}` : base
}

const BUCKET_ENDS: readonly (readonly [endMinute: number, bucket: DailySummaryTimeBucket])[] = [
  [11 * 60, 'morning'], [17 * 60, 'afternoon'], [21 * 60, 'evening'], [24 * 60, 'night'],
]

function bucketAt(minutes: number) {
  return BUCKET_ENDS.find(([end]) => minutes < end) ?? BUCKET_ENDS[3]!
}

export function getDailySummaryTimeBucket(date: Date = new Date(), timeZone?: string | null): DailySummaryTimeBucket {
  return bucketAt(getAccountDateTime(date, timeZone).minutes)[1]
}

export function getMsUntilNextDailySummaryTimeBucket(date: Date = new Date(), timeZone?: string | null): number {
  const now = getAccountDateTime(date, timeZone)
  const [end, bucket] = bucketAt(now.minutes)
  return Math.max(60_000, millisecondsUntilChange(millisecondsUntilMinute(date, now.minutes, end), 24 * 60 * 60_000, (offset) => {
    const then = getAccountDateTime(new Date(date.getTime() + offset), timeZone)
    return then.date === now.date && bucketAt(then.minutes)[1] === bucket
  }))
}
