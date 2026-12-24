import { expect, type Page } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema, habitMetricsSchema } from '@orbit/shared/types/habit'
import { LAYOUT_ORIGIN } from '../support/env'
import { test as subscriptionTest } from './upgrade-fixtures'
import { waitForSettledAstraStack } from './shell-conversation-entry'
import { routeProgressMonth } from './progress-month-fixture'

const habitId = 'habit-1'
const habit = habitDetailSchema.parse(makeHabitDetail())
const metrics = habitMetricsSchema.parse({
  currentStreak: 1,
  longestStreak: 1,
  weeklyCompletionRate: 100,
  monthlyCompletionRate: 100,
  totalCompletions: 1,
  lastCompletedDate: null,
})

const CLEARANCE = 16

async function endOfPage(page: Page) {
  return page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('[data-shell-scroller]')
    if (!shell) return null
    const regions = Array.from(document.querySelectorAll<HTMLElement>('.k-scroll')).filter((region) => region.getBoundingClientRect().height > 0)
    const region = regions.find((candidate) => candidate.scrollHeight > candidate.clientHeight) ?? regions[0] ?? shell
    region.scrollTop = region.scrollHeight
    shell.scrollTop = shell.scrollHeight
    const lastContent = Array.from(region.children)
      .filter((child) => !child.hasAttribute('data-shell-scroll-origin') && child.getBoundingClientRect().height > 0)
      .at(-1)
    const bottom = Array.from(document.querySelectorAll('[data-shell-bottom]')).at(-1)
    if (!lastContent || !bottom) return null
    return { clearance: bottom.getBoundingClientRect().top - lastContent.getBoundingClientRect().bottom }
  })
}

const destinations = [
  ['Hoje', '/'],
  ['Calendário', '/calendar'],
  ['Progresso', '/progress'],
  ['Perfil', '/profile'],
  ['Habit detail', `/habits/${habitId}`],
  ['Sobre', '/about'],
  ['Avisos', '/notifications'],
  ['Busca', '/search'],
  ['Support', '/support'],
  ['Not found', '/layout-missing'],
] as const

for (const width of [412, 1280] as const) {
  test.describe(`shell scroller at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })
    test.beforeEach(async ({ context }) => routeProgressMonth(context))

    for (const [name, path] of destinations) {
      test(`${name} clears the pinned chrome`, async ({ page, context }) => {
        if (name === 'Habit detail') {
          await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habitId)}`, (route) => route.fulfill({ json: habit }))
          await context.route(`${LAYOUT_ORIGIN}${API.habits.logs(habitId)}`, (route) => route.fulfill({ json: [] }))
          await context.route(`${LAYOUT_ORIGIN}${API.habits.metrics(habitId)}`, (route) => route.fulfill({ json: metrics }))
        }
        await page.goto(path)
        if (name === 'Habit detail') await expect(page.getByRole('heading', { name: habit.title })).toBeVisible()
        await waitForSettledAstraStack(page)
        await page.evaluate(() => document.fonts.ready)
        const geometry = await endOfPage(page)
        expect(geometry, `${name} has measurable page content`).not.toBeNull()
        expect(geometry!.clearance, `${name} last content clears pinned chrome`).toBeGreaterThanOrEqual(CLEARANCE)
      })
    }

    test('Perfil last group clears navigation', async ({ page }) => {
      await page.goto('/profile')
      await expect(page.getByTestId('profile-settings-groups').filter({ visible: true }).first()).toBeVisible()
      await waitForSettledAstraStack(page)
      const geometry = await endOfPage(page)
      expect(geometry).not.toBeNull()
      expect(geometry!.clearance).toBeGreaterThanOrEqual(CLEARANCE)
    })

    for (const path of ['/privacy', '/terms'] as const) {
      test(`${path} has no unused pinned-chrome clearance`, async ({ page }) => {
        await page.goto(path)
        const scroller = page.locator('[data-shell-scroller]')
        await expect(scroller).toBeVisible()
        await expect(page.locator('[data-shell-bottom]')).toHaveCount(0)
        expect(await scroller.evaluate((element) => getComputedStyle(element).paddingBottom)).toBe('0px')
      })
    }
  })
}

for (const width of [412, 1280] as const) {
  for (const subscriptionState of ['free', 'stripe'] as const) {
    subscriptionTest.describe(`${subscriptionState === 'free' ? 'Pro' : 'Assinatura'} shell scroller at ${width}px`, () => {
      subscriptionTest.use({ appLocale: 'en', subscriptionState, viewport: { width, height: 915 } })

      subscriptionTest('clears the pinned chrome after content loads', async ({ page }) => {
        await page.goto('/upgrade')
        const screen = page.locator('[data-upgrade-screen]')
        await expect(screen).toHaveAttribute('aria-busy', 'false')
        await expect(screen.getByRole('heading', { level: 1 })).toBeVisible()
        const geometry = await endOfPage(page)
        expect(geometry).not.toBeNull()
        expect(geometry!.clearance).toBeGreaterThanOrEqual(CLEARANCE)
      })
    })
  }
}
