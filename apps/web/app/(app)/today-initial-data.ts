import { API } from '@orbit/shared/api'
import { deduplicateHabitList, habitKeys } from '@orbit/shared/query'
import {
  buildHabitQueryString,
  buildUrlWithQuery,
  fetchAllPaginatedItems,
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
    showGeneralOnToday: false,
  })
  const queryKey = habitKeys.list(habitListQueryFilters(filters, true))

  try {
    const firstPage = await readHabitsPage(filters)
    const items = await fetchAllPaginatedItems<HabitScheduleItem, PaginatedResponse<HabitScheduleItem>>(
      async (page) => page === 1 ? firstPage : readHabitsPage({ ...filters, page }),
    )
    return { queryKey, items: deduplicateHabitList(items), totalCount: firstPage.totalCount }
  } catch {
    return null
  }
}
