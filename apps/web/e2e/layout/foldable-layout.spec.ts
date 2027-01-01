import { openTodayListOptions } from './hydration-guard'
import { openTodayView } from './today-views'
import { completeInstallOnboarding } from './install-onboarding'
import { expect, type Locator, type Page } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { calendarMonthResponseSchema, createPaginatedSchema, habitDetailSchema, habitMetricsSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { goalSchema, paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import { LAYOUT_ORIGIN } from '../support/env'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { loadAppFonts } from '../../__tests__/support/app-fonts'

const fixtureDate = '2026-09-04'

const windows = ([[360, 740], [600, 900], [1100, 900]] as const)
  .flatMap(([width, height]) => [{ width, height }, { width: height, height: width }])
const habit = habitDetailSchema.parse({ ...makeHabitDetail(), description: 'A recurring habit with a longer description to exercise wrapping in the phone column.' })
const metrics = habitMetricsSchema.parse({ currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 100, monthlyCompletionRate: 100, totalCompletions: 1, lastCompletedDate: null })
const goals = paginatedGoalResponseSchema.parse({
  items: Array.from({ length: 8 }, (_, index) => goalSchema.parse({
    id: `foldable-goal-${index}`, title: `Read a longer book series ${index}`, description: null,
    targetValue: 10, currentValue: 2, unit: 'books', status: 'Active', deadline: null,
    position: index, createdAtUtc: '2026-08-01T12:00:00Z', completedAtUtc: null,
    progressPercentage: 20, linkedHabits: [],
  })),
  page: 1, pageSize: 100, totalCount: 8, totalPages: 1,
})

async function assertColumnGeometry(page: Page, viewportWidth: number) {
  const column = page.locator('[data-shell-column]').last()
  await expect(column).toBeVisible()
  const geometry = await column.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const available = element.parentElement!.getBoundingClientRect()
    const scroller = element.querySelector<HTMLElement>('[data-shell-scroller]')!
    const regions = Array.from(element.querySelectorAll<HTMLElement>('.k-scroll')).filter((region) => region.getBoundingClientRect().height > 0)
    const region = regions.find((candidate) => candidate.scrollHeight > candidate.clientHeight) ?? regions[0] ?? scroller
    region.scrollTop = region.scrollHeight
    scroller.scrollTop = scroller.scrollHeight
    const chrome = element.querySelector('[data-shell-bottom]')
    const content = Array.from(region.children).filter((child) => !child.hasAttribute('data-shell-scroll-origin') && child.getBoundingClientRect().height > 0).at(-1)!
    // WHY: a page that centres its parts in a block as tall as the screen has its last part above the block bottom, so the last part that a person reads is the measure. https://www.w3.org/WAI/WCAG22/Understanding/reflow.html
    const reads = (node: Element) => node.matches('button, a, input, textarea, [role="button"]') || Array.from(node.childNodes).some((part) => part.nodeType === Node.TEXT_NODE && part.textContent!.trim() !== '')
    const flows = (node: Element) => !['absolute', 'fixed'].includes(getComputedStyle(node).position) && !node.closest('[aria-hidden="true"]') && node.getBoundingClientRect().height > 0
    const lastRead = Math.max(0, ...Array.from(content.querySelectorAll('*')).filter((node) => reads(node) && flows(node)).map((node) => node.getBoundingClientRect().bottom))
    const contentBottom = lastRead > 0 ? Math.min(lastRead, content.getBoundingClientRect().bottom) : content.getBoundingClientRect().bottom
    const horizontalScrollers = Array.from(element.querySelectorAll<HTMLElement>('*'))
      .filter((child) => ['auto', 'scroll'].includes(getComputedStyle(child).overflowX))
      .filter((child) => child.getBoundingClientRect().width > 1 && child.getBoundingClientRect().height > 1)
      .map((child) => {
        const target = child.getBoundingClientRect()
        return { left: target.left, right: target.right, label: child.getAttribute('aria-label') ?? 'horizontal scroller' }
      })
    return {
      documentWidth: document.documentElement.scrollWidth,
      width: bounds.width, left: bounds.left, right: bounds.right,
      leftGap: bounds.left - available.left, rightGap: available.right - bounds.right,
      scrollerWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth,
      clearance: chrome ? chrome.getBoundingClientRect().top - contentBottom : null,
      chromeBottom: chrome?.getBoundingClientRect().bottom,
      viewportHeight: window.innerHeight, horizontalScrollers,
    }
  })
  expect(geometry.documentWidth).toBe(viewportWidth)
  expect(geometry.scrollerWidth).toBe(geometry.clientWidth)
  if (geometry.chromeBottom !== undefined) expect(geometry.chromeBottom).toBeLessThanOrEqual(geometry.viewportHeight)
  for (const scroller of geometry.horizontalScrollers) {
    expect(scroller.left, scroller.label).toBeGreaterThanOrEqual(geometry.left - 1)
    expect(scroller.right, scroller.label).toBeLessThanOrEqual(geometry.right + 1)
  }
}

async function assertReachableControls(container: Locator) {
  const controls = container.locator('button, input, textarea, a, [role="tab"]')
  for (const control of await controls.all()) {
    if (!await control.isVisible() || await control.evaluate((element) => element.closest('.sr-only') !== null)) continue
    const bounds = await control.boundingBox()
    if (!bounds || bounds.width <= 1 || bounds.height <= 1) continue
    await control.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }))
    await expect(control).toBeInViewport({ ratio: 0.99 })
    const geometry = await control.evaluate((element) => {
      const column = element.closest('[data-shell-column]') ?? element.closest('main')!.firstElementChild!
      const target = element.getBoundingClientRect()
      const bounds = column.getBoundingClientRect()
      return { left: target.left, right: target.right, columnLeft: bounds.left, columnRight: bounds.right }
    })
    expect(geometry.left).toBeGreaterThanOrEqual(geometry.columnLeft - 1)
    expect(geometry.right).toBeLessThanOrEqual(geometry.columnRight + 1)
  }
}

for (const { width, height } of windows) {
  test.describe(`foldable destinations at ${width} by ${height}`, () => {
    test.use({ viewport: { width, height } })

    for (const [name, path] of [['Hoje', '/'], ['Calendário', '/calendar'], ['Progresso', '/progress'], ['Metas', '/progress/goals'], ['Sequência', '/progress/streak'], ['Conquistas', '/progress/achievements'], ['Perfil', '/profile'], ['Habit detail', `/habits/${habit.id}`]] as const) {
      test(`${name} stays inside the window and keeps every control reachable`, async ({ page, context }) => {
        await context.addCookies([{ name: 'i18n_locale', value: 'en', url: LAYOUT_ORIGIN }])
        await setLayoutProfileSession(context, profileFixture)
        const habits = createPaginatedSchema(habitScheduleItemSchema).parse({
          items: Array.from({ length: 12 }, (_, index) => makeHabitScheduleItem({
            id: `foldable-habit-${index}`, title: `${'Read a longer book chapter '.repeat(4)}${index}`,
            scheduledDates: [fixtureDate], dueDate: fixtureDate, children: [], hasSubHabits: false,
          })),
          page: 1, pageSize: 200, totalCount: 12, totalPages: 1,
        })
        await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habits }])
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth, (route) => route.fulfill({ json: calendarMonthResponseSchema.parse({ habits: habits.items, logs: {} }) }))
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.goals.list, (route) => route.fulfill({ json: goals }))
        await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, (route) => route.fulfill({ json: habit }))
        await context.route(`${LAYOUT_ORIGIN}${API.habits.logs(habit.id)}`, (route) => route.fulfill({ json: [] }))
        await context.route(`${LAYOUT_ORIGIN}${API.habits.metrics(habit.id)}`, (route) => route.fulfill({ json: metrics }))
        await page.goto(name === 'Hoje' ? `/?date=${fixtureDate}` : path)
        await loadAppFonts(page)
        if (name === 'Hoje') {
          await openTodayView(page, en, 'all')
          await expect(page.locator('[data-habit-title]')).toHaveCount(habits.items.length)
          await expect(page.locator('[data-habit-title]').first()).toHaveAttribute('data-habit-title', habits.items[0]!.title)
        }
        if (name === 'Calendário') {
          await expect(page.getByRole('radio', { name: en.calendar.view.month, exact: true })).toBeChecked()
          await expect(page.getByTestId('calendar-grid')).toBeVisible()
          await page.getByTestId(`calendar-day-select-${fixtureDate}`).click()
          await expect(page.getByText(habits.items[0]!.title, { exact: true })).toBeVisible()
        }
        if (name === 'Progresso') await expect(page.locator('a[href="/progress/goals"]')).toBeVisible()
        if (name === 'Metas') await expect(page.getByText(goals.items[0]!.title, { exact: true })).toBeVisible()
        if (name === 'Habit detail') await expect(page.getByRole('heading', { name: habit.title, exact: true })).toBeVisible()
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
        await page.evaluate(() => document.fonts.ready)
        await assertColumnGeometry(page, width)
        if (name === 'Hoje') {
          await openTodayListOptions(page, en.habits.listOptions)
          await page.getByRole('menu', { name: en.habits.listOptions })
            .getByRole('menuitem', { name: en.habits.refresh }).click()
          await expect(page.locator('[data-habit-title]')).toHaveCount(habits.items.length)
          await expect(page.locator('[data-habit-title]').first()).toHaveAttribute('data-habit-title', habits.items[0]!.title)
          await expect(page.getByRole('menu', { name: en.habits.listOptions })).toHaveCount(0)
          const listOptions = page.locator('header.k-top')
            .getByRole('button', { name: en.habits.listOptions, exact: true })
          await expect(listOptions).toBeFocused()
          await expect(listOptions).toBeInViewport({ ratio: 0.99 })
          const target = (await listOptions.boundingBox())!
          const safeViewport = await listOptions.evaluate((element) => {
            const style = getComputedStyle(element)
            return {
              left: Number.parseFloat(style.getPropertyValue('--safe-left')),
              right: window.innerWidth - Number.parseFloat(style.getPropertyValue('--safe-right')),
              top: Number.parseFloat(style.getPropertyValue('--safe-top')),
              bottom: window.innerHeight - Number.parseFloat(style.getPropertyValue('--safe-bottom')),
            }
          })
          expect(target.width).toBeGreaterThanOrEqual(44)
          expect(target.height).toBeGreaterThanOrEqual(44)
          expect(target.x).toBeGreaterThanOrEqual(safeViewport.left)
          expect(target.x + target.width).toBeLessThanOrEqual(safeViewport.right)
          expect(target.y).toBeGreaterThanOrEqual(safeViewport.top)
          expect(target.y + target.height).toBeLessThanOrEqual(safeViewport.bottom)
        }
        await assertReachableControls(page.locator('[data-shell-column]').last())
        if (name === 'Hoje') await assertColumnGeometry(page, width)
      })
    }
  })
}

test.describe('tablet day at 820 by 1180', () => {
  test.use({ viewport: { width: 820, height: 1180 } })
  test('shows the six open habits on the dial', async ({ page, context }) => {
    await setLayoutProfileSession(context, profileFixture)
    const habits = createPaginatedSchema(habitScheduleItemSchema).parse({
      items: Array.from({ length: 6 }, (_, index) => makeHabitScheduleItem({
        id: `tablet-habit-${index}`, title: `Habit ${index + 1}`,
        scheduledDates: [fixtureDate], dueDate: fixtureDate, children: [], hasSubHabits: false,
      })),
      page: 1, pageSize: 200, totalCount: 6, totalPages: 1,
    })
    await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habits }])
    await page.goto(`/?date=${fixtureDate}`)
    const moons = page.locator('.k-dial .k-moon')
    await expect(moons).toHaveCount(6)
    await expect.poll(() => moons.evaluateAll((nodes) => nodes.filter((node) => Number(getComputedStyle(node).opacity) > 0.5).length)).toBe(6)
  })
})
