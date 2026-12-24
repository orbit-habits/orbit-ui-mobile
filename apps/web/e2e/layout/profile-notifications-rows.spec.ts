import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

for (const width of [412, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    test.describe(`Notification switch rows at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: locale })

      for (const consent of [true, false]) {
        test(`aligns answered email consent ${consent} with the device switch`, async ({ page, context }) => {
          const profile = profileSchema.parse({ ...profileFixture, language: locale, marketingEmailConsent: consent })
          await setLayoutProfileSession(context, profile)
          await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
          await page.addInitScript(() => {
            Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' })
          })
          await page.goto('/profile/notifications')
          const messages = locale === 'en' ? en : ptBR
          await page.getByRole('button', { name: messages.profile.notify.blockedDone, exact: true }).click()
          const group = page.locator('[data-screen="sentence"] .k-group')
          const email = group.getByRole('switch', { name: messages.profile.marketingEmails.title, exact: true })
          const device = group.getByRole('switch', { name: messages.profile.settingsRows.alertsOnThisDevice, exact: true })
          await expect(email).toBeVisible()
          await expect(device).toBeVisible()
          await expect(email).toHaveAttribute('aria-checked', String(consent))
          await expect(group.locator('svg')).toHaveCount(0)
          await page.evaluate(() => document.fonts.ready)
          const bounds = await Promise.all([device, email].map((control) => control.evaluate((button) => {
            const row = button.closest('[data-slot="list-row"]')!.getBoundingClientRect()
            const control = button.getBoundingClientRect()
            const track = button.querySelector('[data-slot="switch-track"]')!.getBoundingClientRect()
            const title = button.querySelector('[data-slot="list-row-title"]')!
            return {
              top: row.top,
              bottom: row.bottom,
              switchRight: track.right,
              switchInset: row.right - track.right,
              switchWidth: track.width,
              switchHeight: control.height,
              trackHeight: track.height,
              titleClipped: title.scrollWidth > title.clientWidth,
              insideViewport: track.right <= innerWidth - 16,
            }
          })))
          const [deviceBounds, emailBounds] = bounds
          expect(deviceBounds!.switchRight).toBe(emailBounds!.switchRight)
          for (const row of bounds) {
            expect(row.switchInset).toBe(0)
            expect(row.switchHeight).toBeGreaterThanOrEqual(44)
            expect(row.trackHeight).toBe(26)
            expect(row.switchWidth).toBe(44)
            expect(row.titleClipped).toBe(false)
            expect(row.insideViewport).toBe(true)
          }
          expect(deviceBounds!.bottom).toBeLessThanOrEqual(emailBounds!.top)
          const noteTop = await page.getByText(messages.profile.settingsRows.remindersNote, { exact: true })
            .evaluate((element) => element.getBoundingClientRect().top)
          expect(emailBounds!.bottom).toBeLessThan(noteTop)
        })
      }
    })
  }
}
