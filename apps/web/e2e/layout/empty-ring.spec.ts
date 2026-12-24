import { expect, type Locator } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { showTodayRows } from './today-rows'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import { createPaginatedSchema, habitDetailSchema, habitMetricsSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'

const selectedDate = '2026-09-04'
const children = [0, 1].map((position) => makeHabitScheduleItem({
  id: `empty-ring-child-${position}`, title: `Child ${position}`, position,
  children: [], hasSubHabits: false, scheduledDates: [selectedDate],
}))
const habits = createPaginatedSchema(habitScheduleItemSchema).parse({
  ...emptyHabitsPageFixture,
  items: [makeHabitScheduleItem({ id: 'empty-ring-parent', title: 'Rotina', children, scheduledDates: [selectedDate] })],
  totalCount: 1,
})
const goals = paginatedGoalResponseSchema.parse({
  items: [createMockGoal({ id: 'empty-ring-goal', title: 'Ler mais', currentValue: 0, progressPercentage: 0 })],
  page: 1, pageSize: 100, totalCount: 1, totalPages: 1,
})
const leaf = habitDetailSchema.parse({ ...makeHabitDetail(), id: 'empty-ring-leaf', title: 'Ler', children: [], hasSubHabits: false, dueDate: selectedDate, isCompleted: false })
const leafMetrics = habitMetricsSchema.parse({ currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null })

async function expectNoPaintedAccent(ring: Locator) {
  await expect(ring).toBeVisible()
  expect(await ring.evaluate((element) => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--primary)'
    element.append(probe)
    const primary = getComputedStyle(probe).color
    probe.remove()
    return Array.from(element.querySelectorAll('circle, path')).filter((circle) => {
      const style = getComputedStyle(circle)
      if (style.visibility !== 'visible' || style.stroke === 'none' || Number(style.strokeWidth.replace('px', '')) === 0) return false
      for (let ancestor: Element | null = circle; ancestor; ancestor = ancestor.parentElement) {
        const ancestorStyle = getComputedStyle(ancestor)
        if (ancestorStyle.display === 'none' || Number(ancestorStyle.opacity) === 0) return false
      }
      return style.stroke === primary
    }).length
  })).toBe(0)
}

for (const width of [412, 1280]) {
  for (const mode of ['dark', 'light'] as const) {
    test.describe(`empty ring tracks at ${width}px in ${mode}`, () => {
      test.use({ viewport: { width, height: 915 }, colorScheme: mode })

      test.beforeEach(async ({ page, context }) => {
        const profile = profileSchema.parse({ ...profileFixture, language: 'pt-BR', themePreference: mode })
        await context.addCookies([{ name: 'i18n_locale', value: 'pt-BR', url: LAYOUT_ORIGIN }])
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habits }])
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.goals.list,
          (route) => route.fulfill({ json: goals }))
      })

      test('Hoje paints only the parent track at zero of two children done', async ({ page }) => {
        await page.goto('/')
        await showTodayRows(page)
        const parent = page.getByTestId('habit-row').filter({ hasText: 'Rotina' })
        const ring = parent.locator('[data-habit-row-control="check"]')
        await expect(ring).toHaveAttribute('aria-label', /0\/2/)
        const check = ring.locator('[data-habit-check]')
        await expect(check).toHaveCSS('width', '24px')
        await expect(check).toHaveCSS('height', '24px')
        expect(await check.evaluate((element) => parseFloat(getComputedStyle(element).borderTopLeftRadius))).toBeGreaterThanOrEqual(12)
        await expect(check).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
        expect(await check.evaluate((element) => getComputedStyle(element).boxShadow)).toContain('2px inset')
        await expect(check.locator('path')).toHaveCount(0)
        await expectNoPaintedAccent(ring)
      })

      test('a habit with nothing logged shows no success colour on its page', async ({ page, context }) => {
        for (const [path, json] of [[API.habits.get(leaf.id), leaf], [API.habits.logs(leaf.id), []], [API.habits.metrics(leaf.id), leafMetrics]] as const) {
          await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path, (route) => route.fulfill({ json }))
        }
        await page.goto(`/habits/${leaf.id}`)
        const log = page.getByRole('button', { name: ptBr.habits.logHabit, exact: true })
        await expect(log).toBeVisible()
        await expect(page.getByRole('button', { name: ptBr.habits.detail.undoLog, exact: true })).toHaveCount(0)
        const ring = page.locator('[data-scene="day-circle"]')
        await expect(ring).toBeVisible()
        await expect(ring.locator('circle.k-on')).toHaveCount(0)
        await expect(page.locator('main .k-on')).toHaveCount(0)
      })

      test('Progresso paints only the goal track at zero percent', async ({ page }) => {
        await page.goto('/progress/goals')
        const goal = page.locator('[data-goal-id="empty-ring-goal"]')
        await expect(goal).toBeVisible()
        const fill = goal.locator('.k-lane > i')
        await expect(fill).toHaveCSS('width', '0px')
        expect(await fill.evaluate((element) => {
          const probe = document.createElement('span')
          probe.style.color = 'var(--primary)'
          element.append(probe)
          const primary = getComputedStyle(probe).color
          probe.remove()
          return getComputedStyle(element).backgroundColor === primary
        })).toBe(false)
      })
    })
  }
}
