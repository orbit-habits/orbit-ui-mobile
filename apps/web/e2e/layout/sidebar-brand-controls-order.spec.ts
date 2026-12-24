import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'
import { setLayoutFixtureSession } from './profile-session'
import { expectPressDim } from './press-dim'

const notifications = notificationsResponseSchema.parse({
  items: [createMockNotification({ isRead: false })],
  unreadCount: 12,
})

for (const width of [1024, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    for (const mode of ['light', 'dark'] as const) {
      test.describe(`sidebar brand controls order at ${width}px in ${locale} and ${mode}`, () => {
        test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { themePreference: mode } })

        test('puts the bell on the lockup row and the theme action before the toggle, expanded and collapsed', async ({ page, context }) => {
          const words = locale === 'en' ? en : ptBR
          await setLayoutFixtureSession(context, [{ path: API.notifications.list, body: notifications }])
          await page.goto('/')
          const sidebar = page.locator('[data-shell-sidebar]')
          const toggle = sidebar.locator('[data-shell-sidebar-toggle]')
          const bell = sidebar.getByRole('button', { name: new RegExp(`^${words.notifications.bell}`) })
          await expect(toggle).toHaveAttribute('aria-expanded', 'true')
          await expect(bell.locator('[data-notification-dot]')).toHaveCount(1)

          for (const collapsed of [false, true, false]) {
            await expect(toggle).toHaveAttribute('aria-expanded', String(!collapsed))
            await expect(async () => {
              const geometry = await sidebar.evaluate(element => {
                const bounds = (node: Element) => {
                  const rect = node.getBoundingClientRect()
                  return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height }
                }
                const tools = ['[data-shell-search]', 'button:has(.tabler-icon-bell)', '[data-theme-toggle]', '[data-shell-sidebar-toggle]']
                  .map((selector) => bounds(element.querySelector(selector)!))
                return { sidebar: bounds(element), tools, overflow: element.scrollWidth > element.clientWidth }
              })
              expect(geometry.overflow).toBe(false)
              for (const tool of geometry.tools) {
                expect(tool.width).toBeGreaterThanOrEqual(44)
                expect(tool.height).toBeGreaterThanOrEqual(44)
                expect(tool.left).toBeGreaterThanOrEqual(geometry.sidebar.left)
                expect(tool.right).toBeLessThanOrEqual(geometry.sidebar.right)
              }
              for (const [first, second] of geometry.tools.slice(0, -1).map((tool, index) => [tool, geometry.tools[index + 1]!] as const)) {
                const apart = second.left >= first.right - 0.5 || second.top >= first.bottom - 0.5
                expect(apart, 'a tool follows the one before it').toBe(true)
                expect(second.top + second.left, 'reading order').toBeGreaterThanOrEqual(first.top + first.left)
              }
            }).toPass()
            await expectPressDim(bell)
            await toggle.click()
          }
          await bell.click()
          await expect(page).toHaveURL(/\/notifications$/)
        })
      })
    }
  }
}
