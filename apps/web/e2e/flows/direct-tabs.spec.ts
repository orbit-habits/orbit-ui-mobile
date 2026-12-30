import { watchTabMotion } from '../tab-motion'
import { expect, test } from './support'

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`the four main tabs change without a fade or slide at ${viewport.width}px`, async ({ page }) => {
    test.slow()
    await page.setViewportSize(viewport)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    await page.goto('/')
    const link = (name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true })
    await expect(link('Today')).toHaveAttribute('aria-current', 'page', { timeout: 60_000 })
    const read = await watchTabMotion(page)
    for (const name of ['Calendar', 'Progress', 'Profile', 'Today']) {
      const tab = link(name)
      await tab.click()
      await expect(tab).toHaveAttribute('aria-current', 'page', { timeout: 60_000 })
      await expect(page.locator('[data-route-loading]')).toHaveCount(0)
      await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeAttached()
      expect(await read(), name).toEqual([])
    }
  })
}
