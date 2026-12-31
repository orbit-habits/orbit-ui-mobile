import { expect, test } from './support'

for (const { width, height, visible } of [
  { width: 820, height: 1180, visible: 6 },
  { width: 768, height: 1024, visible: 6 },
  { width: 390, height: 844, visible: 4 },
  { width: 430, height: 932, visible: 4 },
]) {
  test.describe(`${width} by ${height}`, () => {
    test.use({ viewport: { width, height } })
    test('the open day fits the arc', async ({ page }) => {
      for (let i = 1; i <= 6; i += 1) {
        expect((await page.request.post('/api/habits', { data: { title: `Tablet habit ${i}`, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
      }
      await page.goto('/')
      const habits = page.locator('.k-dial .k-moon').filter({ hasText: 'Tablet habit' })
      await expect(habits).toHaveCount(6)
      await expect.poll(() => habits.evaluateAll((nodes) => nodes.filter((node) => Number(getComputedStyle(node).opacity) > 0.5).length)).toBe(visible)
    })
  })
}
