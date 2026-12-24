import { expect, type Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'

async function assertSettingsRow(row: Locator) {
  const bounds = await row.evaluate((element) => ({ height: element.getBoundingClientRect().height, clipped: element.scrollWidth > element.clientWidth }))
  expect(bounds.height).toBeGreaterThanOrEqual(44)
  expect(bounds.clipped).toBe(false)
}

for (const width of [412, 1280]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : ptBR
    test.describe(`Compact settings rows at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: locale })

      test('Sobre keeps all four destinations as whole rows without an icon', async ({ page }) => {
        await page.goto('/about')
        const destinations = page.locator('#orbit-main').getByTestId('about-content').getByTestId('about-destinations')
        await expect(destinations.getByRole('button')).toHaveCount(4)
        for (const label of [messages.about.featureGuide, messages.about.support, messages.about.terms, messages.about.privacy]) {
          const row = destinations.getByRole('button', { name: label, exact: true })
          await expect(row).toBeVisible()
          await assertSettingsRow(row)
          await expect(row.locator('svg')).toHaveCount(0)
        }
      })

      test('Perfil lists four destinations and keeps export in Conta as a plain row', async ({ page }) => {
        await page.goto('/profile')
        const navigation = page.locator('[data-testid="profile-settings-group-you"]:visible')
        const links = navigation.getByRole('link')
        await expect(links).toHaveCount(4)
        for (const link of await links.all()) await assertSettingsRow(link)
        await page.locator('a[href="/profile/account"]:visible').first().click()
        const exportRow = page.getByTestId('profile-settings-group-account').getByRole('button', { name: messages.profile.settingsRows.export, exact: true })
        await assertSettingsRow(exportRow)
      })
    })
  }
}
