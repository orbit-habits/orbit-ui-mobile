import { cache } from 'react'
import { API } from '@orbit/shared/api'
import { deduplicateHabitList, habitKeys } from '@orbit/shared/query'
import {
  buildHabitQueryString,
  buildUrlWithQuery,
  fetchAllPaginatedItems,
  HABIT_LIST_PAGE_SIZE,
  habitListQueryFilters,
} from '@orbit/shared/utils'
import {
  createPaginatedSchema,
  habitScheduleItemSchema,
  type HabitScheduleItem,
  type HabitsFilter,
  type PaginatedResponse,
} from '@orbit/shared/types/habit'
import { serverRenderFetch } from '@/lib/server-fetch'
import { buildTodayFilters } from './today-model'

const paginatedHabitsSchema = createPaginatedSchema(habitScheduleItemSchema)

export interface TodayInitialHabits {
  queryKey: ReturnType<typeof habitKeys.list>
  items: HabitScheduleItem[]
  totalCount: number
  updatedAt?: number
}

async function readHabitsPage(filters: HabitsFilter): Promise<PaginatedResponse<HabitScheduleItem>> {
  const page = await serverRenderFetch(
    buildUrlWithQuery(API.habits.list, buildHabitQueryString(filters)),
    { cache: 'no-store' },
    paginatedHabitsSchema,
  )
  if (!page) throw new Error('The session expired before the habits preload')
  return page
}

export async function loadTodayInitialHabits(
  requestedDate: string | undefined,
  today: string,
  showGeneralOnToday = false,
): Promise<TodayInitialHabits | null> {
  const dateStr = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
    ? requestedDate
    : today
  const filters = buildTodayFilters({
    dateStr,
    isTodayDate: dateStr === today,
    searchQuery: '',
    selectedFrequency: null,
    selectedTagIds: [],
    showGeneralOnToday,
  })
  const requestFilters = filters.pageSize ? filters : { ...filters, pageSize: HABIT_LIST_PAGE_SIZE }
  const queryKey = habitKeys.list(habitListQueryFilters(filters, true))

  try {
    const firstPage = await readHabitsPage(requestFilters)
    const items = await fetchAllPaginatedItems<HabitScheduleItem, PaginatedResponse<HabitScheduleItem>>(
      async (page) => page === 1 ? firstPage : readHabitsPage({ ...requestFilters, page }),
    )
    return {
      queryKey,
      items: deduplicateHabitList(items),
      totalCount: firstPage.totalCount,
      updatedAt: Date.now(),
    }
  } catch {
    return null
  }
}

const getRenderTodayHabitsCache = cache(() => new Map<string, Promise<TodayInitialHabits | null>>())

export function readRenderTodayInitialHabits(
  requestedDate: string | undefined,
  today: string,
  showGeneralOnToday = false,
): Promise<TodayInitialHabits | null> {
  const requestCache = getRenderTodayHabitsCache()
  const cacheKey = `${requestedDate ?? ''}:${today}:${showGeneralOnToday}`
  const existing = requestCache.get(cacheKey)
  if (existing) return existing
  const pending = loadTodayInitialHabits(requestedDate, today, showGeneralOnToday)
  requestCache.set(cacheKey, pending)
  return pending
}
