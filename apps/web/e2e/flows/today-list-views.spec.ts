import { expect, test, WORDS } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const habits = {
  en: { daily: 'Drink water', general: 'Call dentist' },
  'pt-BR': { daily: 'Beber água', general: 'Ligar para o dentista' },
} as const

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`opens Today All and General views before the list engine preloads without a React error (${language})`, async ({ page }) => {
      const words = WORDS[language]
      const { daily, general } = habits[language]
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      expect((await page.request.post('/api/habits', { data: { title: daily, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
      expect((await page.request.post('/api/habits', { data: { title: general, isGeneral: true } })).ok()).toBe(true)

      const errors: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text())
      })
      page.on('pageerror', (error) => {
        errors.push(error.message)
      })

      await page.goto('/')
      await page.getByRole('radio', { name: words.habits.viewAll, exact: true }).click()
      const rows = page.locator('[data-virtual-rows]')
      await expect(rows.getByText(daily, { exact: true })).toBeVisible()
      await expect(rows.getByText(general, { exact: true })).toHaveCount(0)
      const allErrors = errors.splice(0)

      await page.reload()
      await page.getByRole('radio', { name: words.habits.viewGeneral, exact: true }).click()
      await expect(rows.getByText(general, { exact: true })).toBeVisible()
      await expect(rows.getByText(daily, { exact: true })).toHaveCount(0)
      const generalErrors = errors.splice(0)

      expect({ allErrors, generalErrors }).toEqual({ allErrors: [], generalErrors: [] })
    })
  })
}
