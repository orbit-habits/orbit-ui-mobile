import { API } from '@orbit/shared/api'
import { expect, test, WORDS } from './support'

for (const width of [412, 1280]) {
  test.describe(`${width}px`, () => {
    test.use({ language: 'pt-BR', viewport: { width, height: 915 } })

    test('keeps focus on the habit after a keyboard reorder', async ({ page }) => {
      expect((await page.request.put(API.calendar.dismiss)).ok()).toBe(true)
      for (const title of ['Ler', 'Caminhar', 'Rotina']) {
        expect((await page.request.post(API.habits.create, { data: { title, isGeneral: true } })).ok()).toBe(true)
      }
      await page.goto('/')
      await page.getByRole('radio', { name: WORDS['pt-BR'].habits.viewGeneral, exact: true }).click()
      const list = page.locator('[data-habit-list]')
      const rows = list.getByTestId('habit-row')
      const first = rows.filter({ hasText: 'Ler' })
      const body = first.locator('[data-habit-row-body]')
      await expect(body).toBeVisible()
      await body.focus()
      await page.keyboard.press('Alt+ArrowDown')
      await expect(list.getByRole('status').filter({ hasText: 'Ler foi movido para a posição 2 de 3' })).toHaveAttribute('aria-live', 'polite')
      await expect(rows.nth(0)).toHaveAttribute('data-habit-title', 'Caminhar')
      await expect(rows.nth(1)).toHaveAttribute('data-habit-title', 'Ler')
      await expect(body).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(first.locator('[data-habit-row-control="check"]')).toBeFocused()
      await page.reload()
      await page.getByRole('radio', { name: WORDS['pt-BR'].habits.viewGeneral, exact: true }).click()
      await expect(rows.nth(1)).toHaveAttribute('data-habit-title', 'Ler')
    })
  })
}
