import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, finishCreate, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const CASES = [
  { language: 'en', words: en, phrase: 'Walk the dog every day at 7pm', title: 'Walk the dog' },
  { language: 'pt-BR', words: ptBR, phrase: 'Beber 2 litros de água todo dia às 8h', title: 'Beber 2 litros de água' },
] as const

for (const { language, words, phrase, title } of CASES) {
  test.describe(language, () => {
    test.use({ language })

    test(`the review shows the title that is saved (${language})`, async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/')
      await expect(page.getByRole('radio', { name: words.habits.viewAll, exact: true })).toBeVisible()
      await page.getByRole('button', { name: words.nav.createHabit, exact: true })
        .or(page.getByRole('button', { name: words.habits.createManually, exact: true })).first().click()

      await page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill(phrase)
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await finishCreate(page, words, words.habits.createHabit)
      await expect(page.getByRole('heading', { name: words.habits.flow.confirm.question, exact: true })).toBeVisible()
      const inSentence = title.charAt(0).toLowerCase() + title.slice(1)
      await expect(page.getByText(inSentence, { exact: true }).first()).toBeVisible()

      await page.getByRole('button', { name: words.habits.createHabit, exact: true }).click()
      await page.getByRole('button', { name: words.result.seeToday, exact: true }).click()
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible()
    })
  })
}
