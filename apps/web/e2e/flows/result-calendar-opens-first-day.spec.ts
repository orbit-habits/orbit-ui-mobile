import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, finishCreate, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const PT_WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

for (const [language, words] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`View in the calendar opens the first day of a new habit that starts later (${language})`, async ({ page }) => {
      test.setTimeout(120_000)
      const today = new Date()
      const firstDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2)
      const title = language === 'en' ? 'Yoga' : 'Ioga'
      const phrase = language === 'en'
        ? `${title} every ${firstDay.toLocaleDateString('en', { weekday: 'long' })} at 6pm`
        : `${title} toda ${PT_WEEKDAYS[firstDay.getDay()]} às 18h`

      await page.goto('/habits/new')
      await page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill(phrase)
      await finishCreate(page, words, words.habits.createHabit)
      await page.getByRole('button', { name: words.habits.createHabit, exact: true }).click()

      await page.getByRole('button', { name: words.result.seeCalendar, exact: true }).click()
      const firstDayKey = firstDay.toLocaleDateString('sv')
      await expect(page).toHaveURL(new RegExp(`/calendar\\?.*date=${firstDayKey}`))
      await expect(page.locator(`[data-calendar-date="${firstDayKey}"]`)).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText(words.calendar.noHabitsScheduled, { exact: true })).toHaveCount(0)
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible()
    })
  })
}
