import { expect, type Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'

async function assertSettingsRow(row: Locator) {
  const bounds = await row.evaluate((element) => {
    const rectangle = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return {
      height: rectangle.height, width: rectangle.width, clipped: element.scrollWidth > element.clientWidth,
      paddingStart: Number.parseFloat(style.paddingInlineStart), background: style.backgroundColor, radius: style.borderTopLeftRadius, shadow: style.boxShadow,
    }
  })
  expect(bounds.height).toBe(50)
  expect(bounds.width).toBeGreaterThanOrEqual(44)
  expect(bounds.clipped).toBe(false)
  expect([bounds.paddingStart, bounds.background, bounds.radius, bounds.shadow]).toEqual([0, 'rgba(0, 0, 0, 0)', '0px', 'none'])
}

for (const width of [412, 1280]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : ptBR
    test.describe(`Compact settings rows at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: locale })

      test('Sobre keeps all four destinations as plain rows of one height', async ({ page }) => {
        await page.goto('/about')
        const destinations = page.locator('#orbit-main').getByTestId('about-content').getByTestId('about-destinations')
        await expect(destinations.getByRole('button')).toHaveCount(4)
        for (const label of [messages.about.featureGuide, messages.about.support, messages.about.terms, messages.about.privacy]) {
          const row = destinations.getByRole('button', { name: label, exact: true })
          await expect(row).toBeVisible()
          await assertSettingsRow(row)
          await expect(row.locator('svg').first()).toBeVisible()
        }
      })

      test('Perfil lists four destinations and keeps export in Conta as a plain row', async ({ page }) => {
        await page.goto('/profile')
        const navigation = page.getByTestId('profile-settings-group-you')
        const links = navigation.getByRole('link')
        await expect(links).toHaveCount(4)
        for (const link of await links.all()) {
          const box = (await link.boundingBox())!
          expect(box.height).toBeGreaterThanOrEqual(44)
          expect(await link.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(false)
        }
        await page.locator('a[href="/profile/account"]').first().click()
        const exportRow = page.getByTestId('profile-settings-group-account').getByRole('button', { name: messages.profile.settingsRows.export, exact: true })
        await assertSettingsRow(exportRow)
      })
    })
  }
}
