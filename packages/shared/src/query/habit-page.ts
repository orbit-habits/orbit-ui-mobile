import { z } from 'zod'
import { createPaginatedSchema, habitScheduleItemSchema, type HabitScheduleItem, type PaginatedResponse } from '../types/habit'
import { nextTask } from '../utils/next-task'

const HABITS_IN_ONE_CHECK = 40

const pageSchema = createPaginatedSchema(z.unknown())
const itemsSchema = z.array(habitScheduleItemSchema)

/**
 * Checks one page of habits from the server. The check of a full page holds the next press, so it runs in short tasks.
 * https://web.dev/articles/optimize-long-tasks
 */
export async function readHabitPage(answer: unknown): Promise<PaginatedResponse<HabitScheduleItem>> {
  const page = pageSchema.parse(answer)
  const items: HabitScheduleItem[] = []
  while (items.length < page.items.length) {
    if (items.length > 0) await nextTask()
    items.push(...itemsSchema.parse(page.items.slice(items.length, items.length + HABITS_IN_ONE_CHECK)))
  }
  return { ...page, items }
}
