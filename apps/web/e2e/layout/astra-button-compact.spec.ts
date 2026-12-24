import { expect, type BrowserContext, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { getAccountDay } from '@orbit/shared/utils'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { LAYOUT_FIXED_TIME } from './clock.mjs'
import { setLayoutFixtureSession, setLayoutProfileSession } from './profile-session'
import { test } from './layout-test'

const conversation = '[data-shell-conversation="overlay"]'

async function openHoje(page: Page) {
  await page.goto('/')
  await expect(page.locator('header.k-top')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

async function openClientFetchedHojeView(page: Page) {
  await openHoje(page)
  await page.getByRole('radio', { name: en.habits.viewAll, exact: true }).click()
}

async function seedOneHabit(context: BrowserContext) {
  const date = getAccountDay(new Date(LAYOUT_FIXED_TIME), 'UTC')
  const item = makeHabitScheduleItem({ id: 'astra-stack-habit', title: 'Read chapter 1', position: 0,
    dueDate: date, scheduledDates: [date], children: [], hasSubHabits: false })
  const habits = createPaginatedSchema(habitScheduleItemSchema).parse({ items: [item], page: 1, pageSize: 1, totalCount: 1, totalPages: 1 })
  const profile = profileSchema.parse({ ...profileFixture, language: 'en', timeZone: 'UTC' })
  await setLayoutProfileSession(context, profile)
  await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile },
    { path: API.habits.count, body: { count: 1 } }, { path: API.habits.list, body: habits }])
}

for (const width of [1280, 1352]) {
  test.describe(`wide Hoje Astra entry at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })

    test('renders no Orbit touch target and opens the conversation from the sidebar row', async ({ page }) => {
      await openHoje(page)
      await expect(page.getByRole('button', { name: en.shell.astraButton.open, exact: true })).toHaveCount(1)
      await page.locator('[data-shell-sidebar]').getByRole('button', { name: en.shell.astraButton.open, exact: true }).click()
      await expect(page.locator(conversation)).toBeVisible()
    })
  })
}

const TALK = { name: en.shell.astraButton.open, exact: true } as const

for (const width of [412, 840]) {
  test.describe(`compact Hoje Orbit entry at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })

    test('is Orbit itself, a 44 point target clear of the bar, stays put through a drag and opens on a tap', async ({ page, context }) => {
      await seedOneHabit(context)
      await openHoje(page)
      const button = page.getByRole('button', TALK)
      await expect(button).toBeVisible()
      const measure = async () => {
        const [touch, plus, bar] = await Promise.all([button.boundingBox(), page.locator('.k-plus').boundingBox(), page.locator('[data-shell-tab-bar]').boundingBox()])
        return { touch: touch!, plus: plus!, bar: bar! }
      }
      const stack = await measure()
      expect(stack.touch.width).toBeGreaterThanOrEqual(44)
      expect(stack.touch.height).toBeGreaterThanOrEqual(44)
      expect(stack.touch.y + stack.touch.height).toBeLessThanOrEqual(stack.bar.y)
      expect(stack.touch.x).toBeGreaterThanOrEqual(0)
      expect(stack.touch.x + stack.touch.width).toBeLessThanOrEqual(width)

      await page.mouse.move(stack.touch.x + 20, stack.touch.y + 20)
      await page.mouse.down()
      await page.mouse.move(0, 0, { steps: 10 })
      await page.mouse.up()
      await expect(page.locator(conversation)).toHaveCount(0)
      await expect.poll(measure).toEqual(stack)

      await button.click()
      await expect(page.locator(conversation)).toBeVisible()
    })

    test('is reachable once the habits load', async ({ page, context }) => {
      let releaseHabits!: () => void
      const habitsHeld = new Promise<void>(resolve => { releaseHabits = resolve })
      await context.route(url => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.list, async route => {
        await habitsHeld
        await route.continue()
      })
      await openClientFetchedHojeView(page)
      releaseHabits()
      await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
      await expect(page.getByRole('button', TALK)).toBeVisible()
    })
  })
}
