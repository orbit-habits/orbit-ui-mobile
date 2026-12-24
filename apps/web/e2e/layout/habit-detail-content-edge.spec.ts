import { expect } from '@playwright/test'
import { test } from './layout-test'
import { openHabitPage } from './habit-page-fixture'

for (const width of [412, 840, 1100, 1352]) {
  const wide = width >= 1024
  test.describe(`habit detail content edge at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })

    for (const language of ['pt-BR', 'en'] as const) {
      test(`${wide ? 'keeps the words column inside the page' : 'starts the title where the back arrow starts'} in ${language}`, async ({ page, context }) => {
        const habit = await openHabitPage(page, context, { language })
        const content = page.locator('[data-habit-detail-content]')
        const title = content.locator('h1')
        const back = page.locator('header.k-top[data-back] button').first()
        await expect(title).toHaveText(habit.title)
        await expect(back).toBeVisible()
        const titleLeft = await title.evaluate((element) => element.getBoundingClientRect().left)
        const arrowLeft = await back.locator('svg').evaluate((element) => element.getBoundingClientRect().left)
        if (wide) expect(titleLeft).toBeGreaterThan(arrowLeft)
        else expect(Math.abs(titleLeft - arrowLeft)).toBeLessThanOrEqual(0.5)
        expect(await content.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(false)
      })
    }
  })
}
