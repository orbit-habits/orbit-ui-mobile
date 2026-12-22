import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test, expect } from './support'

test.use({ viewport: { width: 360, height: 640 } })

for (const [language, texts] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`the month shows the days of a new habit that repeats on some weekdays (${language})`, async ({ page }) => {
      const today = new Date()
      const inTwoDays = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2)
      const created = await page.request.post('/api/habits', {
        data: { title: 'Yoga', frequencyUnit: 'Day', frequencyQuantity: 1, days: [today, inTwoDays].map((day) => day.toLocaleDateString('en', { weekday: 'long' })) },
      })
      expect(created.ok(), await created.text()).toBe(true)

      await page.goto('/calendar')
      await page.getByRole('radio', { name: texts.calendar.view.month, exact: true }).click()
      await expect(page.getByTestId('calendar-orbit-line')).toBeVisible()
      await expect(page.getByText(texts.calendar.emptyMonth, { exact: true })).toHaveCount(0)
      await expect(page.getByTestId('calendar-orbit-line')).not.toContainText(/Nothing planned in|Nada marcado em/)
      await page.locator(`[data-calendar-date="${today.toLocaleDateString('sv')}"] button`).click()
      await expect(page.getByTestId('calendar-orbit-line')).toContainText(language === 'en' ? '0 of 1 done.' : '0 de 1 feito.')
      await expect(page.getByText('Yoga').first()).toBeVisible()
      await page.screenshot({ path: `/tmp/month-weekday-${language}.png` })
    })
  })
}
