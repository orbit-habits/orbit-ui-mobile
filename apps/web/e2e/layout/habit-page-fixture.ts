import type { BrowserContext, Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createPaginatedSchema, habitDetailSchema, habitMetricsSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import type { HabitDetail, HabitScheduleItem } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutFixtureSession } from './profile-session'

export const habitPageMetrics = habitMetricsSchema.parse({
  currentStreak: 2, longestStreak: 4, weeklyCompletionRate: 80, monthlyCompletionRate: 74.6, totalCompletions: 2, lastCompletedDate: null,
})

export interface HabitPageOptions {
  language?: 'en' | 'pt-BR'
  detail?: Partial<HabitDetail>
  schedule?: Partial<HabitScheduleItem>
  profile?: Record<string, unknown>
  /** The metrics wait for this promise, so a spec can look at the page while the numbers load. */
  metricsGate?: Promise<void>
}

/** Serves one habit with its list, its logs and its metrics, and signs the session in. Returns the habit that the page shows. */
export async function serveHabitPage(context: BrowserContext, options: HabitPageOptions = {}) {
  const language = options.language ?? 'en'
  const habit = habitDetailSchema.parse({ ...makeHabitDetail(), children: [], ...options.detail })
  const schedule = makeHabitScheduleItem({ id: habit.id, title: habit.title, children: [], hasSubHabits: false, ...options.schedule })
  const habits = createPaginatedSchema(habitScheduleItemSchema).parse({ items: [schedule], page: 1, pageSize: 200, totalCount: 1, totalPages: 1 })
  await context.addCookies([{ name: 'i18n_locale', value: language, url: LAYOUT_ORIGIN }])
  await setLayoutFixtureSession(context, [
    { path: API.profile.get, body: profileSchema.parse({ ...profileFixture, language, ...options.profile }) },
    { path: API.habits.list, body: habits },
  ])
  await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, (route) => route.fulfill({ json: habit }))
  await context.route(`${LAYOUT_ORIGIN}${API.habits.logs(habit.id)}`, (route) => route.fulfill({ json: [] }))
  await context.route(`${LAYOUT_ORIGIN}${API.habits.metrics(habit.id)}`, async (route) => {
    await options.metricsGate
    await route.fulfill({ json: habitPageMetrics })
  })
  return habit
}

export async function openHabitPage(page: Page, context: BrowserContext, options: HabitPageOptions = {}) {
  const habit = await serveHabitPage(context, options)
  await page.goto(`/habits/${habit.id}`)
  await page.evaluate(() => document.fonts.ready)
  return habit
}
