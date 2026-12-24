import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { expectLabelsFit, markRequiredLabels } from './label-fit-contract'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

for (const width of [320, 360, 384, 412]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    test.describe(`Perfil notification labels at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: locale })

      for (const consent of [null, true, false]) {
        test(`keeps labels whole and the two switch rows apart with email consent ${consent}`, async ({ page, context }) => {
          const profile = profileSchema.parse({ ...profileFixture, language: locale, marketingEmailConsent: consent })
          await setLayoutProfileSession(context, profile)
          await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
          await page.addInitScript(() => {
            Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' })
          })
          await page.goto('/profile/notifications')
          const words = locale === 'en' ? en : ptBR
          await page.getByRole('button', { name: words.profile.notify.blockedDone, exact: true }).click()
          const group = page.locator('[data-screen="sentence"] .k-group')
          const device = group.getByRole('switch', { name: words.profile.settingsRows.alertsOnThisDevice, exact: true })
          await expect(device).toBeVisible()
          await markRequiredLabels(group.locator('[data-slot="list-row-title"]'))
          await group.locator('[data-slot="list-row-description"]').evaluateAll((elements) => {
            for (const element of elements) element.setAttribute('data-layout-wraps', '')
          })
          if (consent === null) {
            await expect(group.getByRole('switch', { name: words.profile.marketingEmails.title, exact: true })).toHaveCount(0)
            for (const answer of [words.profile.marketingEmails.decline, words.profile.marketingEmails.accept]) {
              await markRequiredLabels(group.getByRole('button', { name: answer, exact: true }))
            }
            const question = group.getByText(words.profile.marketingEmails.question, { exact: true })
            await question.evaluate((element) => element.setAttribute('data-layout-wraps', ''))
            await markRequiredLabels(question)
          } else {
            const email = group.getByRole('switch', { name: words.profile.marketingEmails.title, exact: true })
            await expect(email).toBeVisible()
            await expect(email).toHaveAttribute('aria-checked', String(consent))
            const bounds = await Promise.all([device, email].map((control) => control.evaluate((button) => {
              const row = button.closest('[data-slot="list-row"]')!.getBoundingClientRect()
              return { top: row.top, bottom: row.bottom }
            })))
            expect(bounds[0]!.bottom).toBeLessThanOrEqual(bounds[1]!.top)
          }
          await expectLabelsFit(page, group)
        })
      }
    })
  }
}
