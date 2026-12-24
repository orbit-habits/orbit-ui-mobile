import { expect, type Locator } from '@playwright/test'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'

const hasMutedColour = (target: Locator, token: string) => target.evaluate((element, colour) => {
  const probe = document.createElement('span')
  probe.style.color = `var(${colour})`
  element.append(probe)
  const muted = getComputedStyle(probe).color
  probe.remove()
  return getComputedStyle(element).color === muted
}, token)

for (const width of [412, 1280]) {
  for (const theme of ['dark', 'light'] as const) {
    test.describe(`blocked push permission at ${width}px in ${theme} mode`, () => {
      test.use({
        viewport: { width, height: 915 },
        appLocale: 'pt-BR',
        layoutProfile: { themePreference: theme },
      })

      test('uses the muted status colour on the blocked page and on the device row', async ({ page }) => {
        await page.addInitScript(() => {
          Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' })
        })
        await page.goto('/profile/notifications')
        await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`))
        const blocked = page.locator('[data-screen="moment"]').getByText(ptBr.settings.notifications.denied, { exact: true })
        await expect(blocked).toBeVisible()
        await expect.poll(() => hasMutedColour(blocked, '--fg-2')).toBe(true)
        await page.getByRole('button', { name: ptBr.profile.notify.blockedDone, exact: true }).click()
        const status = page.locator('[data-screen="sentence"] [data-slot="list-row-description"]').getByText(ptBr.settings.notifications.denied, { exact: true })
        await expect(status).toBeVisible()
        await expect.poll(() => hasMutedColour(status, '--fg-3')).toBe(true)
      })
    })
  }
}
