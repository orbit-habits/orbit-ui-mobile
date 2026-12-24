import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'

for (const width of [320, 412, 1280]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    test.describe(`${locale} profile subscreens at ${width}px`, () => {
      const profile = profileSchema.parse({ ...profileFixture, language: locale, name: 'Ana Silva', email: 'a@b.co', timeZone: 'America/Sao_Paulo', weekStartDay: 1, uses24HourClock: true })
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: profile })
      test.beforeEach(async ({ context }) => {
        await context.route(`${LAYOUT_ORIGIN}${API.profile.get}`, (route) => route.fulfill({ json: profile }))
      })

      test('draws the account as two groups of plain rows: no icon, no chevron, one line each', async ({ page }) => {
        await page.goto('/profile/account')
        const surface = page.getByTestId('profile-settings-group-account')
        await expect(page.getByRole('heading', { level: 1, name: words.profile.submenus.account, exact: true })).toBeVisible()
        await expect(surface.getByRole('switch', { name: words.profile.analytics.title })).toBeVisible()
        const groups = surface.locator('.k-group')
        await expect(groups).toHaveCount(2)
        await expect(groups.first().locator(':scope > *')).toHaveCount(3)
        await expect(groups.last().locator(':scope > *')).toHaveCount(2)
        await expect(surface.locator('[data-slot="list-row-chevron"], [data-slot="list-row-leading"]')).toHaveCount(0)
        await page.evaluate(() => document.fonts.ready)
        const titles = surface.locator('[data-slot="list-row-title"]')
        await expect(titles).toHaveCount(5)
        for (const title of await titles.all()) {
          expect(await title.evaluate((element) => {
            const text = document.createRange()
            text.selectNodeContents(element)
            const lines = new Set([...text.getClientRects()].map((rect) => Math.round(rect.top)))
            return lines.size === 1 && text.getBoundingClientRect().width <= element.getBoundingClientRect().width + 1
          })).toBe(true)
        }
        await expect(surface.getByText(words.profile.settingsRows.export, { exact: true })).toBeVisible()
        const start = surface.getByText(words.profile.settingsRows.startOver, { exact: true })
        const startLeft = await start.evaluate((element) => element.getBoundingClientRect().left)
        const exportLeft = await surface.getByText(words.profile.settingsRows.export, { exact: true }).evaluate((element) => element.getBoundingClientRect().left)
        expect(startLeft).toBe(exportLeft)
        const remove = surface.getByText(words.profile.settingsRows.deleteAccount, { exact: true })
        expect(await remove.evaluate((element) => {
          const probe = document.createElement('span')
          probe.style.color = 'var(--status-bad-text)'
          element.parentElement!.append(probe)
          const expected = getComputedStyle(probe).color
          probe.remove()
          return getComputedStyle(element).color === expected
        })).toBe(true)
      })

      test('says the preferences as one sentence whose four pickers open on their word', async ({ page }) => {
        await page.goto('/profile/preferences')
        const surface = page.getByTestId('profile-settings-group-preferences')
        await expect(page.getByRole('heading', { level: 1, name: words.profile.submenus.preferences, exact: true })).toHaveCount(1)
        await expect(surface.locator('[data-slot="list-row"], [data-slot="list-row-title"]')).toHaveCount(0)
        const pickers = [
          /English|portugu[eê]s/i,
          /24/,
          /S[aã]o Paulo/,
          /Monday|segunda/i,
        ]
        for (const value of pickers) {
          const word = surface.getByRole('button', { name: value }).first()
          await expect(word).toBeVisible()
          await expect(word).toHaveAttribute('aria-expanded', 'false')
          await word.click()
          await expect(word).toHaveAttribute('aria-expanded', 'true')
          await word.click()
        }
        await expect(surface.getByRole('button', { name: words.profile.sentence.change.replace('{value}', words.profile.sentence.motionOn) }).first()).toBeVisible()
      })
    })
  }
}
