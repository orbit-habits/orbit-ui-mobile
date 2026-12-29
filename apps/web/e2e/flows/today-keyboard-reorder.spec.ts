import { API } from '@orbit/shared/api'
import { expect, test, WORDS } from './support'

const cases = [
  { language: 'pt-BR', width: 1280, height: 915, titles: ['Ler', 'Caminhar', 'Rotina'], daily: 'Beber água' },
  { language: 'en', width: 360, height: 640, titles: ['Read', 'Walk', 'Routine'], daily: 'Drink water' },
] as const

for (const { language, width, height, titles, daily } of cases) {
  test.describe(language, () => {
    test.use({ language, viewport: { width, height } })

    test('keeps keyboard focus on the reordered habit when drag controls finish loading', async ({ page }) => {
      const words = WORDS[language]
      expect((await page.request.put(API.calendar.dismiss)).ok()).toBe(true)
      expect((await page.request.post(API.habits.create, { data: { title: daily, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
      for (const title of titles) {
        expect((await page.request.post(API.habits.create, { data: { title, isGeneral: true } })).ok()).toBe(true)
      }

      await page.goto('/')
      const all = page.getByRole('radio', { name: words.habits.viewAll, exact: true })
      await expect.poll(() => all.evaluate((radio) => Object.keys(radio).some((key) => key.startsWith('__reactProps')))).toBe(true)
      await all.click()
      await expect(page.getByTestId('habit-row').getByText(daily, { exact: true })).toBeVisible()

      let releaseDragScript = () => {}
      const dragScriptReleased = new Promise<void>((resolve) => { releaseDragScript = resolve })
      await page.route('**/_next/static/chunks/*.js', async (route) => {
        const response = await route.fetch()
        if ((await response.text()).includes('data-sortable-dragging')) await dragScriptReleased
        await route.fulfill({ response })
      })

      const radio = page.getByRole('radio', { name: words.habits.viewGeneral, exact: true })
      const firstTitle = titles[0]
      const list = page.locator('[data-habit-list]')
      const rows = list.getByTestId('habit-row')
      const firstRow = rows.filter({ hasText: firstTitle })
      const body = firstRow.locator('[data-habit-row-body]')
      const loading = list.getByRole('progressbar', { name: words.common.loading, exact: true }).first()
      const announcement = words.habits.reorderMoved.replace('{title}', firstTitle).replace('{position}', '2').replace('{total}', '3')

      async function moveHabit() {
        await body.focus()
        const saved = page.waitForResponse((response) => new URL(response.url()).pathname === API.habits.reorder && response.request().method() === 'PUT')
        await page.keyboard.press('Alt+ArrowDown')
        expect((await saved).ok()).toBe(true)
        await expect(list.getByRole('status').filter({ hasText: announcement })).toHaveAttribute('aria-live', 'polite')
      }

      let movedWhileLoading = false
      try {
        await radio.click()
        await expect(body.or(loading).filter({ visible: true }).first()).toBeVisible()
        if (await body.isVisible()) {
          await moveHabit()
          movedWhileLoading = true
        }
      } finally {
        releaseDragScript()
      }

      await expect(firstRow.locator('xpath=ancestor::*[@data-sortable-habit]')).toBeVisible()
      if (!movedWhileLoading) await moveHabit()

      await expect(rows.nth(0)).toHaveAttribute('data-habit-title', titles[1])
      await expect(rows.nth(1)).toHaveAttribute('data-habit-title', firstTitle)
      await expect(body).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(firstRow.locator('[data-habit-row-control="check"]')).toBeFocused()
    })
  })
}
