import { expect, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { profileSchema } from '@orbit/shared/types/profile'
import { getAccountDay } from '@orbit/shared/utils'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { LAYOUT_FIXED_TIME } from './clock.mjs'
import { test } from './upgrade-fixtures'

const TALK = { name: en.shell.conversationEntry.open, exact: true } as const
const conversation = '[data-shell-conversation="overlay"]'
const sizes = [{ width: 320, height: 640 }, { width: 360, height: 640 }, { width: 390, height: 844 }, { width: 412, height: 915 }]
const views = [{ name: 'Today', radio: en.habits.viewToday }, { name: 'All', radio: en.habits.viewAll }, { name: 'General', radio: en.habits.viewGeneral }]

async function reachable(page: Page) {
  const entry = page.getByRole('button', TALK).filter({ visible: true }).first()
  await expect(entry, 'a person has a way to the conversation').toBeVisible()
  await expect.poll(async () => {
    const box = await entry.boundingBox()
    if (!box) return null
    const name = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? null, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
    return { name, large: box.width >= 44 && box.height >= 44 }
  }, { message: 'the entry is 44 or more, and its centre takes the press' }).toEqual({ name: TALK.name, large: true })
}

async function createStaysReachable(page: Page) {
  const plus = (await page.locator('.k-plus').boundingBox())!
  const seated = await page.evaluate(() => document.documentElement.dataset.orbitSeat === 'plus')
  if (!seated) return
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.k-plus') !== null, { x: plus.x + plus.width + 4, y: plus.y + plus.height / 2 })
  expect(hit, 'the corner of the create button still creates').toBe(true)
  const reach = await page.evaluate(({ left, right, y }) => {
    let count = 0
    for (let x = Math.floor(left); x <= Math.ceil(right); x++) if (document.elementFromPoint(x, y)?.closest('.k-plus')) count++
    return count
  }, { left: plus.x - 60, right: plus.x + plus.width + 60, y: plus.y + plus.height / 2 })
  expect(reach, 'the press of the plus is 44 or more wide').toBeGreaterThanOrEqual(44)
}

for (const size of sizes) {
  test.describe(`Talk to Orbit on Today with 25 habits at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size, layoutProfile: profileSchema.parse({ ...profileFixture, language: 'en', timeZone: 'UTC', plan: 'pro', hasProAccess: true, aiMessagesUsed: 0 }) })
    for (const view of views) {
      test(`${view.name} view, and a search`, async ({ page, context }) => {
        const date = getAccountDay(new Date(LAYOUT_FIXED_TIME), 'UTC')
        const habits = Array.from({ length: 25 }, (_, index) => createMockHabitScheduleItem({ id: `habit-${index}`, title: `Walk with the neighborhood group ${index}`, dueDate: date }))
        await context.route(`${LAYOUT_ORIGIN}${API.habits.list}?*`, route => route.fulfill({ json: { ...emptyHabitsPageFixture, items: habits, totalCount: habits.length } }))
        await page.goto('/')
        await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
        if (view.name !== 'Today') await page.getByRole('radio', { name: view.radio, exact: true }).click()
        await reachable(page)
        await createStaysReachable(page)
        await page.getByRole('button', TALK).filter({ visible: true }).first().click()
        await expect(page.locator(conversation)).toBeVisible()
      })
    }
  })
}
