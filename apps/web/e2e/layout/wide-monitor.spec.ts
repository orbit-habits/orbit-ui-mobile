import { expect, type Page } from '@playwright/test'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { API } from '@orbit/shared/api'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const today = '2026-09-04'
const titles = ['Academia seg qua sex', 'Beber água']
const habits = createPaginatedSchema(habitScheduleItemSchema).parse({
  items: titles.map((title, position) => makeHabitScheduleItem({ id: `habit-${position + 1}`, title, position, children: [], hasSubHabits: false, dueDate: today, dueTime: null, scheduledDates: [today], isOverdue: false, isCompleted: false })),
  page: 1, pageSize: 200, totalPages: 1, totalCount: titles.length,
})

async function spanOfVisibleParts(page: Page) {
  return page.locator('#orbit-main').evaluate((main) => {
    const boxes = [...main.querySelectorAll('*')]
      .filter((element) => element.childElementCount === 0 && element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !element.closest('.sr-only') && getComputedStyle(element).position !== 'fixed')
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0)
    return Math.max(...boxes.map((box) => box.right)) - Math.min(...boxes.map((box) => box.left))
  })
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

for (const [locale, messages] of [['en', en], ['pt-BR', ptBR]] as const) {
  for (const [width, height] of [[1920, 1080], [3440, 1440]] as const) {
    test.describe(`${locale} at ${width}x${height}`, () => {
      const profile = profileSchema.parse({ ...profileFixture, plan: 'pro', hasProAccess: true, language: locale, canViewGamification: true, marketingEmailConsent: null })
      test.use({ appLocale: locale, subscriptionState: 'stripe', layoutProfile: profile, viewport: { width, height } })
      test.beforeEach(async ({ context }) => {
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }, { path: API.habits.list, body: habits }])
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === '/api/habits/count', (route) => route.fulfill({ json: { count: titles.length } }))
      })

      test('Today keeps the check of the front habit near its name, and Todos keeps each row at most 720', async ({ page }) => {
        await page.goto('/')
        const name = page.locator('.k-moon.k-on .k-txt b')
        await expect(name).toHaveText(titles[0]!)
        await page.evaluate(() => document.fonts.ready)
        const gap = await name.evaluate((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const end = Math.max(...[...range.getClientRects()].map((line) => line.right))
          return element.closest('.k-moon')!.querySelector(':scope > .k-check')!.getBoundingClientRect().left - end
        })
        expect(gap, 'the name of the front habit to its check').toBeLessThanOrEqual(400)
        await expect.poll(() => spanOfVisibleParts(page), { message: 'the content of Today is one group' }).toBeLessThanOrEqual(1440)
        expect(await sideways(page), 'no sideways scroll on Today').toBe(0)

        await page.getByRole('radio', { name: messages.habits.viewAll, exact: true }).click()
        const rows = page.locator('[data-testid="habit-row"]')
        await expect(rows).toHaveCount(titles.length)
        for (const box of await rows.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width))) {
          expect(box, 'a row of Todos is at most 720').toBeLessThanOrEqual(720)
        }
        expect(await sideways(page), 'no sideways scroll on Todos').toBe(0)
      })

      for (const path of ['/calendar', '/progress', '/progress/streak', '/progress/goals', '/profile', '/upgrade']) {
        test(`${path} is one group of at most 1440`, async ({ page }) => {
          await page.goto(path)
          await expect(page.locator('html[data-booted]')).toBeAttached()
          await expect(page.locator(path === '/profile' ? '[data-testid="profile-shell"] aside' : '#orbit-main [data-screen]').first()).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          // WHY: Orbit flies to its seat after the first paint, so the page is measured once it has settled. https://playwright.dev/docs/test-assertions#expectpoll
          await expect.poll(() => spanOfVisibleParts(page), { message: `${path} is one group` }).toBeLessThanOrEqual(1440)
          expect(await sideways(page), `no sideways scroll on ${path}`).toBe(0)
        })
      }
    })
  }
}
