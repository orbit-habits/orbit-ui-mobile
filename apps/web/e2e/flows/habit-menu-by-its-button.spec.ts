import { expect, test } from './support'

const NEAR = 24

for (const viewport of [{ width: 2560, height: 720 }, { width: 1280, height: 800 }]) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport })

    test('the menu of the habit in front opens next to its button, and the second press closes it', async ({ page, today }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      expect((await page.request.post('/api/habits', { data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
      await page.goto('/')
      const button = page.getByRole('button', { name: today.words.habits.actions.more, exact: true })
      const menu = page.getByRole('menu', { name: 'Read ten pages' })

      await button.click()
      await expect(menu).toBeVisible()
      await expect(button).toHaveAttribute('aria-expanded', 'true')
      const [from, to] = [(await button.boundingBox())!, (await menu.boundingBox())!]
      const across = Math.max(0, to.x - (from.x + from.width), from.x - (to.x + to.width))
      const down = Math.max(0, to.y - (from.y + from.height), from.y - (to.y + to.height))
      expect({ across: across <= NEAR, down: down <= NEAR }, `the menu is ${across} px across and ${down} px down from its button`).toEqual({ across: true, down: true })

      const opened = page.evaluate(() => new Promise<number>((resolve) => {
        let count = 0
        const observer = new MutationObserver((changes) => { count += changes.flatMap((change) => [...change.addedNodes]).filter((node) => node instanceof Element && (node.matches('[role="menu"]') || node.querySelector('[role="menu"]'))).length })
        observer.observe(document.body, { childList: true, subtree: true })
        setTimeout(() => { observer.disconnect(); resolve(count) }, 1200)
      }))
      await button.click()
      expect(await opened, 'the second press opens no menu again').toBe(0)
      await expect(menu).toHaveCount(0)
      await expect(button).toHaveAttribute('aria-expanded', 'false')

      await button.click()
      await expect(menu).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(button).toBeFocused()
    })
  })
}
