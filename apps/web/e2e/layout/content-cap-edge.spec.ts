import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import { notificationsFixture } from '../../test-support/hermetic/mock-api/fixtures/secondary'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { completeInstallOnboarding } from './install-onboarding'
import { setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'
import { expectInsideScreenMargin, expectScreenMargin } from './screen-margin'

const CALENDAR_CELL_BLEED = 10

const expectDeskMargin = (elements: Locator, width: number) => width < 1024 ? expectScreenMargin(elements, width) : expectInsideScreenMargin(elements, width)

for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
  for (const width of [600, 840, 1200, 1352, 1600]) {
    for (const subscriptionState of ['stripe', 'free'] as const) {
      test.describe(`${locale} content caps at ${width}px with ${subscriptionState}`, () => {
        test.use({ appLocale: locale, subscriptionState, viewport: { width, height: 1400 }, layoutProfile: { weekStartDay: 1 } })

        test('starts every capped surface at the one screen margin', async ({ page, context }) => {
          await completeInstallOnboarding(page)
          await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth,
            (route) => route.fulfill({ json: calendarDotsMonth }))
          const items = [0, 1, 2].map((index) => createMockNotification({ id: `content-edge-${index}`, title: `Message ${index}` }))
          await setLayoutFixtureSession(context, [{ path: API.notifications.list, body: notificationsResponseSchema.parse({ ...notificationsFixture, items, unreadCount: items.length }) }])

          await page.goto('/calendar')
          await expectScreenMargin(page.getByTestId('calendar-grid'), width, width < 1024 ? CALENDAR_CELL_BLEED : 0)

          await page.goto('/profile')
          await expectDeskMargin(page.getByTestId('profile-settings-groups').locator('.k-group > *').filter({ visible: true }), width)
          for (const screen of ['account', 'preferences', 'ai', 'notifications']) {
            await page.goto(`/profile/${screen}`)
            const group = page.getByTestId(`profile-settings-group-${screen}`)
            await expect(group.locator('[aria-busy="true"]')).toHaveCount(0)
            await expectDeskMargin(group.locator('.k-group > *, .k-say').filter({ visible: true }), width)
          }

          await page.goto('/notifications')
          const notifications = page.getByRole('list', { name: words.notifications.title, exact: true }).locator(':scope > li')
          await expect(notifications).toHaveCount(items.length)
          await expectScreenMargin(notifications, width)

          await page.goto('/upgrade')
          const upgrade = page.locator('[data-upgrade-screen]')
          await expect(upgrade).toHaveAttribute('aria-busy', 'false')
          await expectScreenMargin(upgrade.getByRole('heading', { level: 1 }).or(upgrade.getByRole('heading', { level: 2 })), width)

          await page.goto('/about')
          const about = page.getByTestId('about-content')
          await expectScreenMargin(about.locator(':scope > *'), width)
          const rows = about.getByTestId('about-destinations').locator('[data-slot="list-row-title"]')
          await expectScreenMargin(rows, width)
        })
      })
    }
  }
}
