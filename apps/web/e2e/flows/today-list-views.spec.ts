import { expect, test, WORDS } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const habits = {
  en: { daily: 'Drink water', general: 'Call dentist' },
  'pt-BR': { daily: 'Beber água', general: 'Ligar para o dentista' },
} as const

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language })

    for (const view of ['all', 'general'] as const) {
      test(`opens Today ${view} view before the list engine preloads without a React error (${language})`, async ({ page }) => {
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
        await expect(page.getByText(daily).first()).toBeVisible()

        const label = view === 'all' ? words.habits.viewAll : words.habits.viewGeneral
        const shown = view === 'all' ? daily : general
        const hidden = view === 'all' ? general : daily
        await page.getByRole('radio', { name: label, exact: true }).click()

        const rows = page.locator('[data-virtual-rows]')
        await expect(rows.getByText(shown, { exact: true })).toBeVisible()
        await expect(rows.getByText(hidden, { exact: true })).toHaveCount(0)
        expect(errors).toEqual([])

        // WHY: a person goes back to Today and opens the view again, so the list renders with its engine already loaded and must log no use() error either. https://react.dev/warnings/conditional-use-of-use
        await page.getByRole('radio', { name: words.habits.viewToday, exact: true }).click()
        await expect(page.getByRole('radio', { name: words.habits.viewToday, exact: true })).toHaveAttribute('aria-checked', 'true')
        await page.getByRole('radio', { name: label, exact: true }).click()
        await expect(rows.getByText(shown, { exact: true })).toBeVisible()
        expect(errors).toEqual([])
      })
    }
  })
}
