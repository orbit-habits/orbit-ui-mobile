import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

const ROWS = { x: 180, y: 400 }

test.use({ viewport: { width: 360, height: 640 } })

for (const [language, texts] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`tapping the active tab in the bottom bar scrolls non-docked and docked pages back to the top (${language})`, async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const ids: string[] = []
      for (let index = 1; index <= 16; index += 1) {
        const created = await page.request.post('/api/habits', { data: { title: `Habit ${index}`, frequencyUnit: 'Day', frequencyQuantity: 1 } })
        expect(created.ok()).toBe(true)
        ids.push(((await created.json()) as { id: string }).id)
      }
      expect((await page.request.post(`/api/habits/${ids[0]}/log`, { data: {} })).ok()).toBe(true)

      const mainScroller = page.locator('main[data-shell-scroller]')
      const tabBar = page.locator('[data-shell-tab-bar]')

      for (const destination of [
        { path: '/profile', label: texts.nav.profile },
        { path: '/calendar', label: texts.nav.calendar },
        { path: '/progress', label: texts.nav.progress },
      ]) {
        await page.goto(destination.path)
        const tab = tabBar.getByRole('link', { name: destination.label, exact: true })
        await expect(tab).toHaveAttribute('aria-current', 'page')
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
        await expect(page.locator('[data-screen="page"] .k-scroll')).toBeVisible()
        await expect.poll(() => mainScroller.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(150)

        await page.mouse.move(ROWS.x, ROWS.y)
        await page.mouse.wheel(0, 500)
        await expect.poll(() => mainScroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(150)

        await tab.click()
        await expect.poll(() => mainScroller.evaluate((node) => node.scrollTop)).toBe(0)
      }

      const todayTab = tabBar.getByRole('link', { name: texts.nav.today, exact: true })
      await todayTab.click()
      await expect(todayTab).toHaveAttribute('aria-current', 'page')
      await expect(page.getByRole('radio', { name: texts.habits.viewToday, exact: true })).toBeChecked()
      await page.mouse.move(ROWS.x, ROWS.y)
      await page.mouse.wheel(0, 40)
      await page.waitForTimeout(300)

      await page.getByRole('radio', { name: texts.habits.viewAll, exact: true }).click()
      const dockedScroller = page.locator('[data-shell-scroller] [data-page-viewport] .k-scroll')
      await expect(dockedScroller).toBeVisible()
      await expect.poll(() => dockedScroller.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(200)
      await page.mouse.move(ROWS.x, ROWS.y)
      await page.mouse.wheel(0, 600)
      await expect.poll(() => dockedScroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(200)
      await page.mouse.wheel(0, -120)
      const backToTop = page.getByRole('button', { name: texts.common.backToTop, exact: true })
      await expect(backToTop).toBeVisible()
      await backToTop.click()
      await expect.poll(() => dockedScroller.evaluate((node) => node.scrollTop)).toBe(0)

      await page.mouse.move(ROWS.x, ROWS.y)
      await page.mouse.wheel(0, 500)
      await expect.poll(() => dockedScroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(150)
      await todayTab.click()
      await expect(page.getByRole('radio', { name: texts.habits.viewToday, exact: true })).toBeChecked()
      await expect.poll(() => mainScroller.evaluate((node) => node.scrollTop)).toBe(0)
    })
  })
}
