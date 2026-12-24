import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { test } from './layout-test'
import { openHabitPage } from './habit-page-fixture'

for (const [locale, messages] of [['en', en], ['pt-BR', ptBr]] as const) {
  for (const width of [412, 1280]) {
    test.describe(`habit page requests to Orbit in ${locale} at ${width}px`, () => {
      test.use({ viewport: { width, height: 915 } })

      test('keeps review, pause and rename once each in the menu, in this order', async ({ page, context }) => {
        await openHabitPage(page, context, { language: locale })
        await page.getByRole('button', { name: messages.habits.actions.more, exact: true }).click()
        const menu = page.getByRole('menu')
        await expect(menu).toBeVisible()
        const asks = [messages.habits.detail.askAstra, messages.shell.composer.chips.habitDetail.pauseThisWeek, messages.shell.composer.chips.habitDetail.rename]
        for (const label of asks) await expect(menu.getByRole('menuitem', { name: label, exact: true })).toHaveCount(1)
        const order = await menu.getByRole('menuitem').evaluateAll((items, names) => names.map((name) => items.findIndex((item) => item.textContent.trim() === name)), asks)
        expect(order).toEqual([...order].sort((left, right) => left - right))
        expect(order.every((index) => index >= 0)).toBe(true)
        await expect(page.getByRole('group', { name: messages.shell.composer.suggestionsLabel, exact: true })).toHaveCount(0)
      })
    })
  }
}
