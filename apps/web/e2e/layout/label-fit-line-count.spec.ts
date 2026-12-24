import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expectLabelsFit, markRequiredLabels } from './label-fit-contract'
import { test } from './upgrade-fixtures'

for (const width of [1100, 1440]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    test.describe(`sidebar visual line count in ${locale} at ${width}px`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 } })

      test('keeps each sidebar label on one visual line and the search icon whole beside its shortcut name', async ({ page }) => {
        await page.goto('/profile')
        const sidebar = page.locator('[data-shell-sidebar]')
        await expect(sidebar).toBeVisible()
        for (const label of [words.nav.today, words.nav.calendar, words.nav.progress, words.nav.profile]) {
          await markRequiredLabels(sidebar.getByRole('link', { name: label, exact: true }))
        }
        const search = sidebar.getByRole('button', { name: new RegExp(`^${words.nav.search}`) })
        await expect(search).toBeVisible()
        await expect(search).toHaveAccessibleName(/^[^,]+, .+$/)
        const boxes = await sidebar.locator('footer button').evaluateAll((buttons) => buttons.map((button) => {
          const box = button.getBoundingClientRect()
          return { width: box.width, height: box.height, right: box.right }
        }))
        const sidebarRight = (await sidebar.boundingBox())!.x + (await sidebar.boundingBox())!.width
        for (const box of boxes) {
          expect(box.width).toBeGreaterThanOrEqual(44)
          expect(box.height).toBeGreaterThanOrEqual(44)
          expect(box.right).toBeLessThanOrEqual(sidebarRight)
        }
        await expectLabelsFit(page, sidebar)
      })
    })
  }
}
