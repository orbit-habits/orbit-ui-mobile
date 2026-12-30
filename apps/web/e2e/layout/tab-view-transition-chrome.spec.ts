import { expect, type BrowserContext, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { getAccountDay } from '@orbit/shared/utils'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_FIXED_TIME } from './clock.mjs'
import { setLayoutFixtureSession, setLayoutProfileSession } from './profile-session'
import { test } from './layout-test'
import { watchTabMotion } from '../tab-motion'
import { showTodayRows } from './today-rows'

const SHELL_SCROLLER = '[data-shell-scroller]'
const SAMPLE = 24
const LEAVING_SCROLL_OFFSET = 40

async function seedHabits(context: BrowserContext, count: number) {
  const date = getAccountDay(new Date(LAYOUT_FIXED_TIME), 'UTC')
  const items = Array.from({ length: count }, (_, index) => makeHabitScheduleItem({
    id: `tab-transition-habit-${index}`, title: `Read chapter ${index + 1}`, position: index,
    dueDate: date, scheduledDates: [date], children: [], hasSubHabits: false }))
  const habits = createPaginatedSchema(habitScheduleItemSchema).parse({ items, page: 1, pageSize: count, totalCount: count, totalPages: 1 })
  const profile = profileSchema.parse({ ...profileFixture, language: 'en', timeZone: 'UTC', mascotMotionEnabled: false })
  await setLayoutProfileSession(context, profile)
  await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile },
    { path: API.habits.count, body: { count } }, { path: API.habits.list, body: habits }])
}

async function sampleCentre(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox()
  expect(box).not.toBeNull()
  return page.screenshot({
    animations: 'allow',
    clip: {
      x: Math.round(box!.x + box!.width / 2 - SAMPLE / 2),
      y: Math.round(box!.y + box!.height / 2 - SAMPLE / 2),
      width: SAMPLE,
      height: SAMPLE,
    },
  })
}

test('the create button stays visible throughout a direct tab switch at 412px', async ({ page, context }) => {
  await seedHabits(context, 1)
  await page.setViewportSize({ width: 412, height: 915 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/calendar')
  const today = page.locator('[data-shell-tab-bar]').getByRole('link', { name: en.nav.today, exact: true })
  await expect(today).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  const read = await watchTabMotion(page)
  await expect(page.locator('.k-plus')).toBeVisible()
  await today.click()
  await expect(today).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('.k-plus')).toBeVisible()
  const arrival = await sampleCentre(page, '.k-plus')
  await expect(page.locator('[data-route-loading]')).toHaveCount(0)
  await expect(page.locator('.k-dial[data-seats-ready]')).toBeVisible()
  expect(await read()).toEqual([])
  const settled = await sampleCentre(page, '.k-plus')
  expect(arrival.equals(settled), 'the create button centre is covered on arrival').toBe(true)
})

test('the leaving page keeps its scroll offset until the tab press and Today opens at its top at 412px', async ({ page, context }) => {
  await seedHabits(context, 32)
  await page.setViewportSize({ width: 412, height: 640 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/profile')
  await expect(page.getByTestId('profile-settings-group-you').filter({ visible: true }).first()).toBeVisible()
  const today = page.locator('[data-shell-tab-bar]').getByRole('link', { name: en.nav.today, exact: true })
  await expect(today).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const scroller = page.locator(SHELL_SCROLLER)
  const leavingOffset = await scroller.evaluate((element, offset) => {
    element.scrollTop = offset
    return element.scrollTop
  }, LEAVING_SCROLL_OFFSET)
  expect(leavingOffset, 'the Profile page does not scroll at this viewport').toBe(LEAVING_SCROLL_OFFSET)

  const read = await watchTabMotion(page)
  await today.evaluate((element, selector) => {
    element.addEventListener('click', () => { element.dataset.offsetAtPress = String(document.querySelector(selector)!.scrollTop) }, { once: true, capture: true })
  }, SHELL_SCROLLER)
  await today.click()
  expect(await today.getAttribute('data-offset-at-press')).toBe(String(leavingOffset))
  await expect(today).toHaveAttribute('aria-current', 'page')
  expect(await read()).toEqual([])
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0)
  await showTodayRows(page)
  await expect(page.getByTestId('habit-row').first()).toBeVisible()
  const settled = await scroller.evaluate((element) => element.scrollTop)
  expect(settled).toBe(0)
})
