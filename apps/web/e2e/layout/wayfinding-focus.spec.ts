import { expect, type BrowserContext, type Locator, type Page, type Request } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockGoal, createMockRecap } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { goalDetailWithMetricsSchema, paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import { habitDetailSchema, habitMetricsSchema, createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { buildAccountScopedStorageKey, buildRecapRequestUrl, ONBOARDING_PRO_PENDING_KEY } from '@orbit/shared/utils'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { readFieldIndicators, inspectFocusedControlRings as inspectFocusedRing, settleFocusAnimations } from './focus-indicators'
import { inspectDestinationHeading } from './destination-heading'
import { HABIT_LIST_FOCUS_OWNER } from './habit-list-focus-owner'
import { getShellConversationEntry } from './shell-conversation-entry'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const habit = habitDetailSchema.parse({ ...makeHabitDetail(), title: 'Caminhar', dueTime: '08:00:00', children: [] })
const schedule = makeHabitScheduleItem({ id: habit.id, title: habit.title, dueTime: habit.dueTime, scheduledDates: ['2026-09-04'], children: [], hasSubHabits: false })
const habits = createPaginatedSchema(habitScheduleItemSchema).parse({ items: [schedule], page: 1, pageSize: 200, totalCount: 1, totalPages: 1 })
const metrics = habitMetricsSchema.parse({ currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 100, monthlyCompletionRate: 100, totalCompletions: 1, lastCompletedDate: null })
const goal = createMockGoal()
const goals = paginatedGoalResponseSchema.parse({ items: [goal], page: 1, pageSize: 100, totalCount: 1, totalPages: 1 })
const goalDetail = goalDetailWithMetricsSchema.parse({ goal: { ...goal, progressHistory: [] }, metrics: {
  progressPercentage: goal.progressPercentage, velocityPerDay: 0, projectedCompletionDate: null, daysToDeadline: null, trackingStatus: 'no_deadline', habitAdherence: [],
} })

async function installCollections(context: BrowserContext) {
  await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habits }])
  for (const [path, payload] of [
    [API.habits.get(habit.id), habit], [API.habits.logs(habit.id), []],
    [API.habits.metrics(habit.id), metrics], [API.goals.list, goals], [API.goals.detail(goal.id), goalDetail],
    [buildRecapRequestUrl('week'), createMockRecap()],
  ] as const) {
    await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path.split('?')[0], (route) => route.fulfill({ json: payload }))
  }
}

async function settle(page: Page, target: Locator) {
  await page.evaluate(() => document.fonts.ready)
  await settleFocusAnimations(target)
}

async function expectWayfindingFocus(page: Page, target: Locator) {
  await expect(target).toHaveCount(1)
  await settle(page, target)
  await page.keyboard.press('Shift')
  await target.evaluate((element) => {
    if (!(element instanceof HTMLElement)) throw new Error('Expected a wayfinding element')
    element.blur()
    if (!element.hasAttribute('tabindex')) element.tabIndex = -1
  })
  const shadowAtRest = await target.evaluate((element) => getComputedStyle(element).boxShadow)
  const indicatorsAtRest = await readFieldIndicators(target, '[tabindex="-1"]')
  await target.focus()
  await expect(target).toBeFocused()
  const paint = await target.evaluate((element) => {
    const style = getComputedStyle(element)
    return { outline: style.outlineStyle, shadow: style.boxShadow }
  })
  expect(paint).toEqual({ outline: 'none', shadow: shadowAtRest })
  expect(await readFieldIndicators(target, '[tabindex="-1"]')).toEqual(indicatorsAtRest)
}

async function expectHabitCreateControls(page: Page, forcedColors = false) {
  await page.getByRole('heading', { name: ptBR.habits.form.newTask, exact: true }).focus()
  const visited = new Set<number>()
  for (let index = 0; index < 100; index += 1) {
    await page.keyboard.press('Tab')
    const ring = await inspectFocusedRing(page)
    if (!ring) continue
    const position = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input, textarea, select, [tabindex]')].indexOf(document.activeElement!))
    if (visited.has(position)) break
    visited.add(position)
    expect(ring.focusVisible).toBe(true)
    if (forcedColors) {
      const focused = page.locator(':focus')
      const fieldPerimeter = await focused.evaluate((element) => element.closest('[data-focus-perimeter]') !== null)
      const root = fieldPerimeter ? '[data-focus-perimeter]' : ':focus'
      expect(await readFieldIndicators(focused, root, { forcedColors: true }), ring.focused).toHaveLength(1)
    } else {
      expect(ring.indicators, ring.focused).toHaveLength(1)
    }
    expect(await page.evaluate(() => document.activeElement?.matches('h1, [data-habit-create-screen]'))).toBe(false)
  }
  expect(visited.size).toBeGreaterThan(3)
}

async function inspectTitles(page: Page) {
  for (const [path, title, entry] of [
    ['/habits/new?from=%2F', ptBR.habits.form.newTask, '/'],
    ['/profile/account', ptBR.profile.submenus.account, '/profile'],
  ] as const) {
    await inspectDestinationHeading(page, path, title, async (heading) => {
      await expectWayfindingFocus(page, heading)
      if (path.startsWith('/habits')) {
        await expectHabitCreateControls(page)
        await page.emulateMedia({ forcedColors: 'active' })
        await expectWayfindingFocus(page, heading)
        await expectHabitCreateControls(page, true)
        await page.emulateMedia({ forcedColors: 'none' })
      }
    })
    await inspectDestinationHeading(page, entry, entry === '/' ? ptBR.nav.today : ptBR.nav.profile, async () => {})
    await inspectDestinationHeading(page, path, title, async (heading) => {
      await expect(heading).toBeFocused()
      await expectWayfindingFocus(page, heading)
    }, async () => {
      if (entry === '/') await page.getByRole('button', { name: ptBR.nav.createHabit, exact: true }).click()
      else await page.getByTestId('profile-settings-group-you').getByRole('link').filter({ hasText: profileFixture.name }).click()
      await expect(page).toHaveURL((url) => url.pathname === path.split('?')[0])
    })
  }
}

const DESTINATION_HOLD_MS = 1500

async function reloadWithPrefetchedDestination(page: Page, path: string) {
  const isPrefetch = (request: Request) => {
    const url = new URL(request.url())
    return url.origin === LAYOUT_ORIGIN && url.pathname === path && request.headers()['next-router-prefetch'] !== undefined
  }
  const prefetch = { started: 0, settled: 0, changedAt: 0 }
  const onStart = (request: Request) => { if (isPrefetch(request)) Object.assign(prefetch, { started: prefetch.started + 1, changedAt: Date.now() }) }
  const onSettle = (request: Request) => { if (isPrefetch(request)) Object.assign(prefetch, { settled: prefetch.settled + 1, changedAt: Date.now() }) }
  page.on('request', onStart)
  page.on('requestfinished', onSettle)
  page.on('requestfailed', onSettle)
  try {
    await page.reload()
    await expect.poll(() => prefetch.started > 0 && prefetch.settled === prefetch.started && Date.now() - prefetch.changedAt > 300).toBe(true)
  } finally {
    page.off('request', onStart)
    page.off('requestfinished', onSettle)
    page.off('requestfailed', onSettle)
  }
}

async function holdDestinationContent(context: BrowserContext, path: string) {
  const forPath = (url: URL) => url.origin === LAYOUT_ORIGIN && url.pathname === path && url.searchParams.has('_rsc')
  await context.route(forPath, async (route) => {
    if (route.request().headers()['next-router-prefetch'] !== undefined) return route.continue()
    await new Promise((resolve) => setTimeout(resolve, DESTINATION_HOLD_MS))
    return route.continue().catch(() => {})
  })
  return () => context.unroute(forPath)
}

async function inspectDestinations(page: Page, context: BrowserContext) {
  await inspectDestinationHeading(page, '/profile', ptBR.nav.profile, async () => {})
  for (const [path, label] of [
    ['/', ptBR.nav.today], ['/calendar', ptBR.nav.calendar], ['/progress', ptBR.nav.progress], ['/profile', ptBR.nav.profile],
  ] as const) {
    await reloadWithPrefetchedDestination(page, path)
    await inspectDestinationHeading(page, path, label, async (heading) => {
      await expect(heading).toBeFocused()
      await expectWayfindingFocus(page, heading)
      const main = page.getByRole('main')
      await expectWayfindingFocus(page, main)
      await expectWayfindingFocus(page, page.locator('[data-shell-scroller]'))
      if (path === '/') {
        const row = page.getByTestId('habit-row').first()
        await expect(row).toBeVisible()
        await expectWayfindingFocus(page, row)
        await expectWayfindingFocus(page, row.locator(`xpath=${HABIT_LIST_FOCUS_OWNER}`))
      }
      if (path === '/progress') {
        await page.locator('a[href="/progress/goals"]').click()
        await expect(page).toHaveURL(/\/progress\/goals$/)
        await page.getByRole('button').filter({ hasText: goal.title }).click()
        await expectWayfindingFocus(page, page.getByRole('heading', { level: 1, name: goal.title, exact: true }))
        await expectWayfindingFocus(page, page.locator('[data-goal-detail]'))
      }
    }, async () => {
      const release = await holdDestinationContent(context, path)
      try {
        await page.getByRole('navigation').getByRole('link', { name: label, exact: true }).click()
        await expect(page).toHaveURL((url) => url.pathname === path)
        await expect(page.locator('[data-route-loading]')).toBeVisible()
      } finally {
        await release()
      }
    })
  }
}

async function inspectConversation(page: Page, width: number) {
  await inspectDestinationHeading(page, '/', ptBR.nav.today, async () => {})
  await inspectDestinationHeading(page, '/', ptBR.chat.title, async (heading) => {
    const panel = page.locator('[data-shell-conversation="overlay"]')
    await expect(panel).toBeVisible()
    await expectWayfindingFocus(page, panel)
    await expectWayfindingFocus(page, panel.locator('[data-composer-root]'))
    await expectWayfindingFocus(page, heading)
    await panel.locator('[data-composer-input]').focus()
    expect((await inspectFocusedRing(page))?.indicators).toHaveLength(1)
  }, () => getShellConversationEntry(page, width, ptBR).click())
}

for (const width of [600, 1352]) {
  for (const mode of ['dark', 'light'] as const) {
    test.describe(`wayfinding focus at ${width}px in ${mode}`, () => {
      test.use({ appLocale: 'pt-BR', layoutProfile: { themePreference: mode }, viewport: { width, height: 915 } })
      test('keeps every owning focus surface quiet and control rings visible', async ({ page, context }) => {
        test.setTimeout(120_000)
        await installCollections(context)
        await inspectTitles(page)
        await inspectDestinations(page, context)
        await inspectDestinationHeading(page, `/habits/${habit.id}`, habit.title, async (heading) => {
          await expect(page.locator('[data-habit-detail-content]')).toBeVisible()
          await expectWayfindingFocus(page, heading)
          await expectWayfindingFocus(page, page.locator('.habit-detail-strip'))
        })
        await inspectDestinationHeading(page, '/notifications', ptBR.notifications.title, async () => {
          await expectWayfindingFocus(page, page.getByRole('list', { name: ptBR.notifications.title, exact: true }))
        })
        await inspectConversation(page, width)
        await page.goto('/wrapped')
        await page.getByRole('button', { name: ptBR.wrapped.start, exact: true }).click()
        await page.getByTestId('wrapped-pager').getByRole('button', { name: ptBR.wrapped.next, exact: true }).click()
        for (const forcedColors of ['none', 'active'] as const) {
          await page.emulateMedia({ forcedColors })
          await page.keyboard.press('Shift')
          for (const id of ['wrapped-previous-zone', 'wrapped-next-zone']) {
            const zone = page.getByTestId(id)
            await zone.focus()
            await expect(zone).toBeFocused()
            expect(await zone.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
            await expect(zone).toHaveCSS('outline-style', 'solid')
            await expect(zone).toHaveCSS('outline-width', '2px')
          }
        }
        await page.emulateMedia({ forcedColors: 'none' })
        const profile = profileSchema.parse({ ...profileFixture, themePreference: mode, language: 'pt-BR' })
        await setLayoutProfileSession(context, profile)
        await page.addInitScript((key) => localStorage.setItem(key, '1'), buildAccountScopedStorageKey(ONBOARDING_PRO_PENDING_KEY, 'hermetic-perf-user'))
        await page.goto('/')
        await expect(page.locator('[data-onboarding-step="paywall"]')).toBeVisible()
        await expectWayfindingFocus(page, page.locator('#onboarding-title'))
        await page.emulateMedia({ forcedColors: 'active' })
        await expectWayfindingFocus(page, page.locator('#onboarding-title'))
      })
    })
  }
}
