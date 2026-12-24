import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import { test } from './upgrade-fixtures'
import { setLayoutFixtureSession } from './profile-session'

const underlined = (title: Element) => getComputedStyle(title).textDecorationLine.includes('underline')

for (const mode of ['light', 'dark'] as const) {
  for (const width of [320, 412, 1352]) {
    test.describe(`Notification row feedback at ${width}px in ${mode}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: 'pt-BR', colorScheme: mode, layoutProfile: { themePreference: mode } })
      test('answers a hover on the body only, and keeps the delete target apart and whole', async ({ page, context }) => {
        const notifications = notificationsResponseSchema.parse({
          items: [false, true].map((isRead) => createMockNotification({ id: `fill-${isRead}`, isRead })),
          unreadCount: 1,
        })
        await setLayoutFixtureSession(context, [{ path: API.notifications.list, body: notifications }])
        await page.goto('/notifications')
        const rows = page.locator('[data-read]')
        await expect(rows).toHaveCount(2)
        for (const row of await rows.all()) {
          const controls = await row.getByRole('button').all()
          expect(controls).toHaveLength(2)
          const [body, remove] = controls as [typeof controls[0], typeof controls[0]]
          const title = row.locator('[data-notification-title]')
          const bodyBox = (await body.boundingBox())!
          const removeBox = (await remove.boundingBox())!
          expect(removeBox.width, 'the delete target is 44 wide').toBeGreaterThanOrEqual(44)
          expect(removeBox.height, 'the delete target is 44 high').toBeGreaterThanOrEqual(44)
          expect(bodyBox.height, 'the body target is 44 high').toBeGreaterThanOrEqual(44)
          expect(bodyBox.x + bodyBox.width, 'the body ends before the delete target').toBeLessThanOrEqual(removeBox.x + 0.5)
          await page.mouse.move(0, 0)
          expect(await title.evaluate(underlined), 'a row at rest is not underlined').toBe(false)
          await body.hover()
          await expect.poll(() => title.evaluate(underlined), 'the body hover underlines the title').toBe(true)
          await remove.hover()
          await expect.poll(() => title.evaluate(underlined), 'the delete hover leaves the title alone').toBe(false)
          await page.mouse.move(0, 0)
        }
      })
    })
  }
}
