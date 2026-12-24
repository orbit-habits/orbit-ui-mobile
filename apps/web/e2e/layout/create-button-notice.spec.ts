import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import { setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const notification = createMockNotification({ title: 'Layout notification' })
const notifications = notificationsResponseSchema.parse({ items: [notification], unreadCount: 1 })

for (const width of [320, 412, 600, 840] as const) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : ptBR
    test.describe(`notice and create button at ${width}px in ${locale}`, () => {
      test.use({ appLocale: locale, subscriptionState: 'trial', viewport: { width, height: 915 } })

      test('keeps the create button uncovered while the queued-delete toast is open', async ({ page, context }) => {
        await setLayoutFixtureSession(context, [{ path: API.notifications.list, body: notifications }])
        await page.goto('/notifications')
        const create = page.locator('.k-plus')
        await expect(create).toBeVisible()
        await page.getByRole('button', { name: messages.notifications.deleteNotification.replace('{title}', notification.title), exact: true }).click()
        const toast = page.locator('[data-shell-notice] [data-kind="neutral"]').filter({ hasText: messages.notifications.deleteQueued })
        await expect(toast).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        await expect(async () => {
          const plus = (await create.boundingBox())!
          const notice = (await toast.boundingBox())!
          const apart = notice.y + notice.height <= plus.y || plus.y + plus.height <= notice.y
            || notice.x + notice.width <= plus.x || plus.x + plus.width <= notice.x
          expect(apart, `toast ${JSON.stringify(notice)} against create ${JSON.stringify(plus)}`).toBe(true)
          const covered = await create.evaluate((element) => {
            const bounds = element.getBoundingClientRect()
            const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
            return !(hit && element.contains(hit))
          })
          expect(covered).toBe(false)
        }).toPass({ timeout: 5000 })
      })
    })
  }
}
