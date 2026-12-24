import { expect } from '@playwright/test'
import { test } from './upgrade-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createUntilSentence, openMoreTile, tileName } from './create-flow'

for (const width of [320, 412, 1280] as const) {
  for (const locale of ['en', 'pt-BR'] as const) {
    test.describe(`checklist template answer at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: locale })
      const words = locale === 'en' ? en : ptBR

      test('keeps the template pill whole, 44 high, rounded, below the checklist field and on its column', async ({ page }) => {
        const screen = await createUntilSentence(page, words)
        await openMoreTile(screen, words, tileName(words.habits.form.checklist))
        const input = screen.getByPlaceholder(words.habits.form.checklistPlaceholder)
        await expect(input).toBeVisible()
        const group = screen.getByRole('radiogroup', { name: words.habits.flow.optional.checklist, exact: true })
        const pill = group.getByRole('radio', { name: words.habits.flow.checklist.useTemplate, exact: true })
        await expect(pill).toBeVisible()
        await expect(pill).not.toContainText(/\d/)
        await pill.hover()
        const inputBox = (await input.boundingBox())!
        const groupBox = (await group.boundingBox())!
        const pillBox = (await pill.boundingBox())!
        const column = (await input.evaluate((element) => element.closest('[data-input-root]')!.getBoundingClientRect().toJSON())) as { left: number; right: number }
        expect(pillBox.height).toBe(44)
        expect(pillBox.x).toBeGreaterThanOrEqual(column.left - 0.5)
        expect(pillBox.x + pillBox.width).toBeLessThanOrEqual(column.right + 0.5)
        expect(groupBox.x).toBeCloseTo(column.left, 0)
        const above = groupBox.y >= inputBox.y + inputBox.height
        const below = groupBox.y + groupBox.height <= inputBox.y
        expect(above || below, 'the pill stands clear of the checklist field').toBe(true)
        expect(await pill.evaluate((element) => getComputedStyle(element).borderRadius)).toBe('24px')
        await expect.poll(() => pill.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
        const fits = await pill.evaluate((element) => element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().height <= 44)
        expect(fits).toBe(true)
      })
    })
  }
}
