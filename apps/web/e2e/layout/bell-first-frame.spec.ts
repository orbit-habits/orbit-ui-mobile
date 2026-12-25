import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const notifications = notificationsResponseSchema.parse({
  items: Array.from({ length: 15 }, (_, index) => createMockNotification({ id: `first-frame-${index}`, isRead: false })),
  unreadCount: 15,
})

test.describe('header bell first frame at 600px', () => {
  test.use({ appLocale: 'pt-BR', viewport: { width: 600, height: 915 } })

  for (const [path, role, controlName] of [['/', 'link', ptBR.nav.search], ['/calendar', 'button', ptBR.calendar.options]] as const) {
    test(`keeps ${path === '/' ? 'Hoje search' : 'Calendário options'} in place when delayed notifications arrive`, async ({ page, context }) => {
      await setLayoutFixtureSession(context, [{ path: API.notifications.list, body: notifications, delayMs: 750 }])
      let releaseNotifications!: () => void
      const notificationGate = new Promise<void>((resolve) => { releaseNotifications = resolve })
      await context.route(`${LAYOUT_ORIGIN}${API.notifications.list}`, async (route) => {
        await notificationGate
        await route.continue()
      })
      try {
        await page.goto(path, { waitUntil: 'domcontentloaded' })
        const control = page.getByRole(role, { name: controlName, exact: true }).filter({ visible: true })
        await expect(control).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        const left = async () => (await control.boundingBox())?.x ?? null
        let firstLeft: number | null = null
        await expect.poll(async () => { firstLeft = await left(); return firstLeft }).not.toBeNull()
        releaseNotifications()
        const bell = page.getByRole('button', { name: /^Avisos não lidos/ }).filter({ visible: true })
        await expect(bell.locator('[data-notification-dot]')).toBeVisible()
        await expect.poll(left).toBe(firstLeft)
      } finally { releaseNotifications() }
    })
  }
})
