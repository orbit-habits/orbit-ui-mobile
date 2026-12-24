import { expect, type Locator, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { emptyGoalsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { routeProgressMonth } from './progress-month-fixture'
import { test } from './upgrade-fixtures'
import { setLayoutFixtureSession } from './profile-session'
import { readExpandedControlGeometry } from './expanded-control-geometry'

async function waitForRoot(page: Page, root: string) {
  if (root === '/calendar') {
    await expect(page.getByTestId('calendar-day-select-2026-09-04')).toBeVisible()
    await expect(page.getByTestId('calendar-grid').getByRole('progressbar')).toHaveCount(0)
  }
  await expect(page.locator('header.k-top').filter({ visible: true }).first()).toBeVisible()
  await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
}

async function measureBell(bell: Locator) {
  return bell.evaluate((element) => {
    const box = (target: Element) => {
      const bounds = target.getBoundingClientRect()
      return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, width: bounds.width, height: bounds.height }
    }
    const dot = element.querySelector('[data-notification-dot]')
    return { control: box(element), icon: box(element.querySelector('svg')!), dot: dot ? box(dot) : null,
      dotHidden: dot?.getAttribute('aria-hidden'), dotRadius: dot ? getComputedStyle(dot).borderRadius : null, text: element.textContent.trim() }
  })
}

for (const locale of ['en', 'pt-BR'] as const) {
  for (const width of [320, 600, 840, 1280]) {
    for (const mode of ['dark', 'light'] as const) {
      for (const unreadCount of [5, 12]) {
        test.describe(`root bell count in ${locale} at ${width} in ${mode} with ${unreadCount} unread`, () => {
          test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { themePreference: mode } })
          const words = locale === 'pt-BR' ? ptBR : en

          test('names the unread count, draws one dot in the corner of the icon, and keeps one 44 target on each root', async ({ page, context }) => {
            const notifications = notificationsResponseSchema.parse({
              items: Array.from({ length: unreadCount }, (_, index) => createMockNotification({ id: `bell-count-${index}`, isRead: false })),
              unreadCount,
            })
            await setLayoutFixtureSession(context, [{ path: API.notifications.list, body: notifications }])
            await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth,
              (route) => route.fulfill({ json: calendarDotsMonth }))
            await routeProgressMonth(context)
            await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.goals.list,
              (route) => route.fulfill({ json: emptyGoalsPageFixture }))
            const label = words.notifications.bellWithCount.replace('{count}', String(unreadCount))
            for (const root of ['/', '/calendar', '/progress', '/profile']) {
              await page.goto(root)
              await waitForRoot(page, root)
              const bell = page.getByRole('button', { name: label, exact: true }).filter({ visible: true })
              await expect(bell).toHaveCount(1)
              await page.evaluate(() => document.fonts.ready)
              await expect(async () => {
                const geometry = await measureBell(bell)
                expect(geometry.text).toBe('')
                expect(geometry.dot).not.toBeNull()
                expect(geometry.dotHidden).toBe('true')
                expect(geometry.dotRadius).not.toBe('0px')
                const target = await bell.evaluate(readExpandedControlGeometry)
                expect(target.width).toBeGreaterThanOrEqual(44)
                expect(target.height).toBeGreaterThanOrEqual(44)
                expect(target.edgeHits).toEqual([true, true, true, true])
                for (const content of [geometry.icon, geometry.dot!]) {
                  expect(content.left).toBeGreaterThanOrEqual(geometry.control.left)
                  expect(content.right).toBeLessThanOrEqual(geometry.control.right)
                  expect(content.top).toBeGreaterThanOrEqual(geometry.control.top)
                  expect(content.bottom).toBeLessThanOrEqual(geometry.control.bottom)
                }
                expect(geometry.dot!.right).toBeGreaterThan(geometry.icon.right - 4)
                expect(geometry.dot!.top).toBeLessThan(geometry.icon.top + 4)
                if (width < 1024) {
                  const header = await page.locator('header.k-top').filter({ visible: true }).first().boundingBox()
                  expect(geometry.control.top).toBeGreaterThanOrEqual(header!.y)
                  expect(geometry.control.bottom).toBeLessThanOrEqual(header!.y + header!.height)
                  expect(geometry.control.right).toBeLessThanOrEqual(width)
                }
              }).toPass({ timeout: 5000 })
            }
          })
        })
      }
    }
  }
}
