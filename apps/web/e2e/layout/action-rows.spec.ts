import { createTranslator } from 'next-intl'
import { setLayoutFixtureSession } from './profile-session'
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { FOCUS_RING_CLEARANCE, INTERACTION_FILL_CLEARANCE } from '@orbit/shared/theme'
import { createMockCalendarSyncEvent, createMockGamificationProfile, createMockGoal, createMockNotification, createMockRescheduleSuggestion, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { calendarAutoSyncStateSchema, calendarEventsResponseSchema } from '@orbit/shared/types/calendar'
import { calendarMonthResponseSchema, createPaginatedSchema, habitDetailSchema, habitMetricsSchema, habitScheduleItemSchema, rescheduleSuggestionResponseSchema } from '@orbit/shared/types/habit'
import { gamificationProfileSchema, retrospectiveResponseSchema, streakInfoSchema } from '@orbit/shared/types/gamification'
import { paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import { profileSchema, type Profile } from '@orbit/shared/types/profile'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import { inspectDestinationHeading } from './destination-heading'

const today = '2026-09-04'
const habitId = 'habit-1'
const habit = habitDetailSchema.parse({ ...makeHabitDetail(), children: [], dueDate: today, dueTime: '08:00:00' })
const schedule = makeHabitScheduleItem({ ...habit, children: [], hasSubHabits: false, scheduledDates: [today], isOverdue: true })
const schedules = Array.from({ length: 20 }, (_, index) => makeHabitScheduleItem({ ...schedule, id: index === 0 ? habitId : `habit-${index + 1}`, title: index === 0 ? habit.title : `Read ${index + 1}`, position: index }))
const habits = createPaginatedSchema(habitScheduleItemSchema).parse({ items: schedules, page: 1, pageSize: 20, totalPages: 3, totalCount: 41 })
const event = createMockCalendarSyncEvent({ title: 'Team meeting', startDate: today, startTime: '09:00', isImported: false })
const events = calendarEventsResponseSchema.parse([event, createMockCalendarSyncEvent({ id: 'event-2', title: 'Planning', startDate: today, startTime: '13:00' }), createMockCalendarSyncEvent({ id: 'event-3', title: 'Review', startDate: today, startTime: '16:00' })])
const notifications = notificationsResponseSchema.parse({ items: [createMockNotification({ isRead: false }), createMockNotification({ id: 'notif-2', title: 'Weekly summary', isRead: true })], unreadCount: 1 })
const streak = streakInfoSchema.parse({ currentStreak: 7, longestStreak: 14, lastActiveDate: today, freezesUsedThisMonth: 0, freezesAvailable: 1, maxFreezesPerMonth: 3, isFrozenToday: false, recentFreezeDates: [] })
const metrics = habitMetricsSchema.parse({ currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 100, monthlyCompletionRate: 100, totalCompletions: 1, lastCompletedDate: null })

async function installActionFixtures(context: BrowserContext, profile: Profile) {
  const responses: ReadonlyArray<readonly [string, unknown]> = [
    [API.habits.get(habitId), habit],
    [API.habits.metrics(habitId), metrics],
    [API.habits.logs(habitId), []],
    [API.habits.calendarMonth, calendarMonthResponseSchema.parse({ habits: schedules, logs: {} })],
    [API.goals.list, paginatedGoalResponseSchema.parse({ items: [createMockGoal(), createMockGoal({ id: 'goal-2', title: 'Walk each week', position: 1 })], page: 1, pageSize: 100, totalCount: 2, totalPages: 1 })],
    [API.gamification.profile, gamificationProfileSchema.parse(createMockGamificationProfile({ lastActiveDate: today }))],
    [API.gamification.streak, streak],
    [API.habits.retrospective, retrospectiveResponseSchema.parse({ period: 'month', metrics: createMockRetrospectiveMetrics(), narrative: { highlights: 'A steady month.', missed: 'Keep reading.', trends: 'Consistent weeks.', suggestion: 'Continue.' }, fromCache: false })],
    [API.calendar.events, events],
    [API.calendar.autoSyncState, calendarAutoSyncStateSchema.parse({ hasGoogleConnection: true, enabled: true, status: 'Idle', lastSyncedAt: null })],
    [API.calendar.autoSyncSuggestions, []],
    [API.habits.rescheduleSuggestion(habitId), rescheduleSuggestionResponseSchema.parse({ suggestion: createMockRescheduleSuggestion({ dueDate: '2026-09-05' }), fromCache: false })],
  ]
  await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }, { path: API.habits.list, body: habits }, { path: API.notifications.list, body: notifications }])
  for (const [path, response] of responses) {
    await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path, (route) => route.fulfill({ json: response }))
  }
}

async function assertActionGeometry(page: Page, surface?: Locator) {
  await page.evaluate(() => document.fonts.ready)
  const owner = surface ?? page.locator('[data-shell-column]')
  const geometry = await owner.evaluate((root) => {
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect()
      return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden'
    }
    const pills = [...root.querySelectorAll<HTMLElement>('.orbit-pill-action')].filter(visible)
    const pairs: Array<{ labels: string[]; heights: number[]; gap: number; iconPair: boolean; filled: boolean; stacked: boolean; inSheet: boolean; requiredWidth: number; availableWidth: number }> = []
    const painted = (element: HTMLElement) => !['rgba(0, 0, 0, 0)', 'transparent'].includes(getComputedStyle(element).backgroundColor)
    const isIconAction = (element: HTMLElement) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const text = walker.currentNode as Text
        if (text.textContent.trim() && !text.parentElement?.closest('[aria-hidden="true"]')) return false
      }
      return !!element.ariaLabel && !!element.querySelector('svg')
    }
    const sharedWidth = (a: HTMLElement, b: HTMLElement) => {
      let shared = a.parentElement!
      while (!shared.contains(b)) shared = shared.parentElement!
      const style = getComputedStyle(shared)
      return shared.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    }
    for (let first = 0; first < pills.length; first += 1) {
      for (let second = first + 1; second < pills.length; second += 1) {
        const a = pills[first]!
        const b = pills[second]!
        const aBox = a.getBoundingClientRect()
        const bBox = b.getBoundingClientRect()
        const overlapX = Math.min(aBox.right, bBox.right) - Math.max(aBox.left, bBox.left)
        const overlapY = Math.min(aBox.bottom, bBox.bottom) - Math.max(aBox.top, bBox.top)
        const stacked = overlapX > 0 && overlapY <= 0
        if (!stacked && overlapY <= 0) continue
        const gap = stacked
          ? Math.max(aBox.top, bBox.top) - Math.min(aBox.bottom, bBox.bottom)
          : Math.max(aBox.left, bBox.left) - Math.min(aBox.right, bBox.right)
        if (gap >= 24) continue
        pairs.push({ labels: [a.textContent || a.ariaLabel || '', b.textContent || b.ariaLabel || ''], heights: [aBox.height, bBox.height], gap, iconPair: isIconAction(a) && isIconAction(b), filled: painted(a) || painted(b), stacked, inSheet: !!a.closest('.orbit-sheet-actions'), requiredWidth: aBox.width + bBox.width + 12, availableWidth: sharedWidth(a, b) })
      }
    }
    return { mediumLabels: pills.filter((pill) => pill.dataset.size === 'md' && painted(pill)).map((pill) => pill.textContent || pill.ariaLabel || ''), pairs }
  })
  expect(geometry.mediumLabels, 'painted medium pills').toHaveLength(Math.min(geometry.mediumLabels.length, 1))
  for (const pair of geometry.pairs) {
    expect(Math.abs(pair.heights[0]! - pair.heights[1]!), pair.labels.join(', ')).toBeLessThan(0.5)
    expect(pair.gap, pair.labels.join(', ')).toBeGreaterThanOrEqual((pair.iconPair ? (pair.filled ? INTERACTION_FILL_CLEARANCE : FOCUS_RING_CLEARANCE) : 8) - 0.5)
    if (pair.stacked && !pair.iconPair && !pair.inSheet) expect(pair.requiredWidth, pair.labels.join(', ')).toBeGreaterThan(pair.availableWidth)
  }
}

for (const width of [412, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : ptBR
    const t = createTranslator({ locale, messages })
    test.describe(`Action rows at ${width}px in ${locale}`, () => {
      const profile = profileSchema.parse({ ...profileFixture, plan: 'pro', hasProAccess: true, language: locale, googleCalendarAutoSyncEnabled: true, canViewGamification: true, marketingEmailConsent: null })
      test.use({ viewport: { width, height: 915 }, appLocale: locale, subscriptionState: 'stripe', layoutProfile: profile })
      test.beforeEach(async ({ context }) => { await installActionFixtures(context, profile) })

      const readySelectors: Readonly<Record<string, string>> = {
        '/': '.k-dial',
        '/progress': '[data-screen]',
        '/progress/goals': '[data-goal-id]',
        '/progress/streak': '[data-screen]',
        '/progress/achievements': '[data-screen]',
        '/profile/account': '[data-testid="profile-settings-group-account"] [data-slot="list-row-title"]',
        '/profile/preferences': '[data-sentence-word]',
        '/profile/ai': '[data-sentence-word]',
        '/profile/notifications': '[data-screen]',
        '/habits/new': '[data-screen]',
        '/upgrade': '.orbit-pill-action',
        '/notifications': '[data-screen]',
        '/about': '[data-testid="about-content"]',
        '/support': '[data-flow-screen] .orbit-pill-action',
      }

      for (const route of ['/', '/progress', '/progress/goals', '/progress/streak', '/progress/achievements', '/profile/account', '/profile/preferences', '/profile/ai', '/profile/notifications', '/habits/new', `/habits/${habitId}`, '/upgrade', '/notifications', '/about', '/support']) {
        test.describe(route, () => {
          if (route === '/habits/new') test.use({ guidedFlows: false })
          test(`${route} keeps adjacent pills in one size with sufficient clearance`, async ({ page }) => {
            if (route === '/progress/streak') {
              await page.addLocatorHandler(page.getByRole('dialog', { name: messages.marketingConsent.prompt.title }), async (dialog) => {
                await dialog.getByRole('button', { name: messages.common.close, exact: true }).click()
              })
            }
            const inspectActions = async () => {
              const main = page.locator('#orbit-main')
              const column = page.locator('[data-shell-column]')
              if (route === '/progress/streak') await page.getByRole('button', { name: t('progressScreen.streak.freezesCount', { banked: streak.streakFreezesAccumulated, ceiling: streak.maxStreakFreezesAccumulated }), exact: true }).click()
              if (route === '/support') await page.locator('[data-flow-screen]').getByRole('radio', { name: messages.profile.support.subjects.problem.option, exact: true }).click()
            if (route === '/support') await expect(page.locator(readySelectors[route]!).first()).toBeVisible()
            else if (route !== `/habits/${habitId}`) await expect(column.locator(readySelectors[route]!).first()).toBeVisible()
              await expect(main.locator('[aria-busy="true"], .skeleton-pulse')).toHaveCount(0)
              if (route === '/habits/new') {
                const submit = column.getByRole('button', { name: messages.habits.flow.continue, exact: true })
                await expect(submit).toBeVisible()
                const tool = column.getByRole('button', { name: messages.habits.form.emojiSuggest, exact: true })
                await expect(tool).toBeVisible()
                const [arrow, word] = [(await submit.boundingBox())!, (await tool.boundingBox())!]
                expect([Math.round(arrow.width), Math.round(arrow.height)], 'the way on is a round of 56').toEqual([56, 56])
                expect(arrow.x, 'the way on stands at the right of the tool').toBeGreaterThan(word.x + word.width)
              }
              if (route === '/upgrade') await expect(page.locator('[data-upgrade-screen]').getByText(messages.upgrade.billing.actions.manage, { exact: true })).toBeVisible()
              if (route === '/progress/goals') await expect(page.locator('[data-goal-id]')).toHaveCount(2)
              if (route === '/notifications') {
                const consent = page.getByRole('dialog', { name: messages.marketingConsent.prompt.title })
                await expect(consent).toBeVisible()
                await consent.getByRole('button', { name: messages.common.close, exact: true }).click()
                await expect(consent).toHaveCount(0)
                const header = column.locator('header.k-top')
                await expect(header.getByRole('button', { name: messages.notifications.options, exact: true })).toBeVisible()
                await expect(main.getByText(notifications.items[0]!.title, { exact: true })).toBeVisible()
                await expect(main.getByText(notifications.items[1]!.title, { exact: true })).toBeVisible()
                await header.getByRole('button', { name: messages.notifications.options, exact: true }).click()
                const menu = page.getByRole('menu', { name: messages.notifications.title, exact: true })
                await expect(menu.getByRole('menuitem', { name: messages.notifications.markAllReadMenu, exact: true })).toBeVisible()
                await menu.getByRole('menuitem', { name: messages.notifications.deleteAll, exact: true }).click()
                const confirmation = page.getByRole('dialog', { name: messages.notifications.deleteAllAction, exact: true })
                await expect(confirmation).toBeVisible()
                const actions = confirmation.locator('[data-slot="action-row"]')
                await expect(actions.locator('.orbit-pill-action')).toHaveCount(2)
                await expect(actions.getByRole('button', { name: messages.common.cancel, exact: true })).toHaveAttribute('data-size', 'sm')
                await expect(actions.getByRole('button', { name: messages.notifications.deleteAllAction, exact: true })).toHaveAttribute('data-size', 'sm')
                await expect(actions).toHaveCSS('justify-content', 'flex-start')
                await expect(actions).toHaveCSS('column-gap', '24px')
                await assertActionGeometry(page, confirmation)
              }
              await assertActionGeometry(page, route === '/progress/streak' ? page.getByRole('dialog', { name: messages.progressScreen.streak.freezes, exact: true }) : route === '/support' ? page.locator('[data-flow-screen]') : undefined)
            }
            if (route === `/habits/${habitId}`) await inspectDestinationHeading(page, route, habit.title, inspectActions, async () => {
              await page.goto(route)
              const consent = page.getByRole('dialog', { name: messages.marketingConsent.prompt.title })
              await expect(consent).toBeVisible()
              await consent.getByRole('button', { name: messages.common.close, exact: true }).click()
              await expect(consent).toHaveCount(0)
            })
            else {
              await page.goto(route)
              await inspectActions()
            }
          })
        })
      }

      test('calendar event rows open preselected imports with one dock action and no per-event pill', async ({ page }) => {
        await page.goto('/calendar')
        const consent = page.getByRole('dialog', { name: messages.marketingConsent.prompt.title })
        await expect(consent).toBeVisible()
        await consent.getByRole('button', { name: messages.common.close, exact: true }).click()
        await expect(consent).toHaveCount(0)
        const detail = page.getByTestId('calendar-day-detail')
        await expect(detail.getByText(messages.calendar.dayDetail.eventsTitle, { exact: true })).toBeVisible()
        for (const calendarEvent of events) {
          const eventRow = detail.locator('.k-row').filter({ has: page.getByText(calendarEvent.title, { exact: true }) })
          await expect(eventRow).toBeVisible()
          await expect(eventRow.getByRole('button')).toHaveCount(1)
          await expect(eventRow.getByRole('button')).not.toHaveClass(/orbit-pill-action/)
          await expect(eventRow.getByRole('button')).not.toHaveAttribute('data-size')
          await expect(eventRow.locator('.orbit-pill-action')).toHaveCount(0)
        }
        await assertActionGeometry(page, detail)
        for (const calendarEvent of events) {
          await detail.locator('.k-row').filter({ has: page.getByText(calendarEvent.title, { exact: true }) }).getByRole('button').click()
          const pick = page.getByRole('heading', { level: 1, name: t('calendar.pickTitle', { count: events.length }).replace('|', ' ') })
          await expect(pick).toBeVisible()
          for (const importEvent of events) {
            const selection = page.locator('[data-calendar-event-row]').filter({ has: page.getByText(importEvent.title, { exact: true }) }).getByRole('button', { name: new RegExp(`^${importEvent.title}`) })
            await expect(selection).toHaveAttribute('aria-pressed', String(importEvent.id === calendarEvent.id))
          }
          const dock = page.getByRole('button', { name: t('calendar.importButton', { count: 1 }), exact: true })
          await expect(dock).toBeEnabled()
          await expect(page.locator('[aria-busy="true"], .skeleton-pulse')).toHaveCount(0)
          await assertActionGeometry(page)
          await page.getByRole('button', { name: messages.common.back, exact: true }).click()
          await expect(pick).toHaveCount(0)
        }
      })

      test('search pagination uses one action row', async ({ page, context }) => {
        const matches = Array.from({ length: 41 }, (_, index) => makeHabitScheduleItem({ ...schedule, id: `search-${index + 1}`, title: `Read ${index + 1}`, position: index, searchMatches: [{ field: 'title', value: null }] }))
        for (const pageNumber of [1, 2, 3]) {
          const response = createPaginatedSchema(habitScheduleItemSchema).parse({ items: matches.slice((pageNumber - 1) * 20, pageNumber * 20), page: pageNumber, pageSize: 20, totalPages: 3, totalCount: matches.length })
          await setLayoutFixtureSession(context, [{ path: API.habits.list, body: response, query: { search: 'Read', page: String(pageNumber) } }])
        }
        await page.goto('/search')
        const consent = page.getByRole('dialog', { name: messages.marketingConsent.prompt.title })
        await consent.getByRole('button', { name: messages.common.close, exact: true }).click()
        await expect(consent).toHaveCount(0)
        await page.getByRole('combobox', { name: messages.habits.search.question }).fill('Read')
        const main = page.getByRole('main')
        const next = main.getByRole('button', { name: messages.habits.search.next, exact: true })
        const previous = main.getByRole('button', { name: messages.habits.search.previous, exact: true })
        await expect(main.getByRole('option')).toHaveCount(20)
        await expect(next).toBeEnabled()
        await next.click()
        await expect(main.getByText('Read 21', { exact: true })).toBeVisible()
        await expect(main.getByRole('listbox')).toHaveAttribute('aria-busy', 'false')
        await expect(previous).toBeEnabled()
        await expect(next).toBeEnabled()
        await expect(previous.locator('xpath=..').locator('.orbit-pill-action')).toHaveCount(2)
        await assertActionGeometry(page, main)
      })

      test('delete confirmation keeps a trailing small action pair', async ({ page }) => {
        await page.goto(`/habits/${habitId}`)
        const consent = page.getByRole('dialog', { name: messages.marketingConsent.prompt.title })
        await expect(consent).toBeVisible()
        await consent.getByRole('button', { name: messages.common.close, exact: true }).click()
        await expect(consent).toHaveCount(0)
        await page.getByRole('button', { name: messages.habits.detail.delete, exact: true }).click()
        const sheet = page.getByRole('dialog', { name: messages.habits.deleteConfirmTitle })
        await expect(sheet).toBeVisible()
        await expect(sheet.locator('.orbit-pill-action')).toHaveCount(2)
        await assertActionGeometry(page, sheet)
      })

      test('reschedule sheet keeps one small action row', async ({ page }) => {
        await page.goto('/')
        const consent = page.getByRole('dialog', { name: messages.marketingConsent.prompt.title })
        await expect(consent).toBeVisible()
        await consent.getByRole('button', { name: messages.common.close, exact: true }).click()
        await expect(consent).toHaveCount(0)
        await expect(page.locator('.k-dial')).toBeVisible()
        await page.getByRole('button', { name: messages.habits.actions.rescheduleAstra, exact: true }).first().click()
        const sheet = page.getByRole('dialog')
        await expect(sheet).toBeVisible()
        await expect(sheet.locator('.orbit-pill-action')).toHaveCount(2)
        await assertActionGeometry(page, sheet)
      })
    })
  }
}
