import { expect } from '@playwright/test'
import { test } from './layout-test'
import en from '@orbit/shared/i18n/en.json'
import { readExpandedControlGeometry } from './expanded-control-geometry'
import { readOutlineVisibility } from './focus-indicators'
import { openHabitPage } from './habit-page-fixture'

for (const width of [412, 1280]) {
  test.describe(`habit page title and pencil focus at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })

    test('leaves the title and the pencil unfocused with no ring on direct load', async ({ page, context }) => {
      await openHabitPage(page, context)
      const title = page.locator('[data-habit-detail-content] h1')
      const pencil = page.getByRole('button', { name: en.habits.editHabit, exact: true })
      await expect(title).toBeVisible()
      for (const control of [title, pencil]) {
        await expect(control).not.toBeFocused()
        expect(await control.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('none')
      }
    })

    test('draws one clear ring on the pencil after Tab and none after a pointer press on the title', async ({ page, context }) => {
      await openHabitPage(page, context)
      const title = page.locator('[data-habit-detail-content] h1')
      const pencil = page.getByRole('button', { name: en.habits.editHabit, exact: true })
      const hit = await pencil.evaluate(readExpandedControlGeometry)
      expect(hit.height).toBeGreaterThanOrEqual(44)
      expect(hit.width).toBeGreaterThanOrEqual(44)
      expect(hit.edgeHits).toEqual([true, true, true, true])
      for (let stop = 0; stop < 40 && !(await pencil.evaluate((element) => element === document.activeElement)); stop += 1) await page.keyboard.press('Tab')
      await expect(pencil).toBeFocused()
      expect(await pencil.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      const ring = await readOutlineVisibility(pencil)
      expect(ring.visible).toBe(true)
      expect(ring.clippedBy).toEqual([])
      await title.click()
      await expect(title).toBeFocused()
      expect(await title.evaluate((element) => element.matches(':focus-visible'))).toBe(false)
      expect(await title.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('none')
    })
  })
}
