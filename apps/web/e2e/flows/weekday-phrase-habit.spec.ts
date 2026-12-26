import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, finishCreate, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const WORK_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']

const CASES = [
  { language: 'pt-BR', words: ptBR, phrase: 'Meditar todo dia útil às 7h', mark: 'todo dia útil', title: 'Meditar', daily: 'todo dia' },
  { language: 'en', words: en, phrase: 'Meditate every weekday at 7am', mark: 'every weekday', title: 'Meditate', daily: 'every day' },
] as const

interface SavedHabit { title: string; days?: string[]; dueTime?: string | null; frequencyUnit?: string | null }

for (const { language, words, phrase, mark, title, daily } of CASES) {
  test.describe(language, () => {
    test.use({ language })

    test(`a habit typed for every weekday repeats Monday to Friday and keeps its title (${language})`, async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/')
      await expect(page.getByRole('radio', { name: words.habits.viewAll, exact: true })).toBeVisible()
      await page.getByRole('button', { name: words.nav.createHabit, exact: true })
        .or(page.getByRole('button', { name: words.habits.createManually, exact: true })).first().click()

      await page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill(phrase)
      const understood = page.getByRole('list', { name: words.habits.form.understood, exact: true })
      await expect(understood.getByRole('listitem').filter({ hasText: mark })).toBeVisible()
      const line = page.getByText(words.habits.flow.what.lineUnderstood.split('{')[0]!)
      await expect(line).toBeVisible()
      await expect(line).not.toContainText(daily)
      await expect(line).toContainText('07:00')

      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(page.getByRole('heading', { name: words.habits.flow.when.question, exact: true })).toHaveCount(0)
      await finishCreate(page, words, words.habits.createHabit)
      await expect(page.getByRole('heading', { name: words.habits.flow.confirm.question, exact: true })).toBeVisible()
      const inSentence = title.charAt(0).toLowerCase() + title.slice(1)
      await expect(page.getByText(inSentence, { exact: true }).first()).toBeVisible()
      await expect(page.getByRole('main')).not.toContainText(mark.split(' ').at(-1)!)
      await page.screenshot({ path: test.info().outputPath('confirm.png'), fullPage: true })

      await page.getByRole('button', { name: words.habits.createHabit, exact: true }).click()
      await expect(page.getByRole('button', { name: words.result.seeToday, exact: true })
        .or(page.getByRole('button', { name: words.result.seeCalendar, exact: true }))).toBeVisible()

      const response = await page.request.get('/api/habits')
      expect(response.ok()).toBe(true)
      const { items = [] } = (await response.json()) as { items?: SavedHabit[] }
      const saved = items.find((habit) => habit.title.startsWith(title))
      expect(saved?.title).toBe(title)
      expect(WORK_WEEK.filter((day) => saved?.days?.includes(day))).toEqual(WORK_WEEK)
      expect(saved?.days).toHaveLength(WORK_WEEK.length)
      expect(saved?.dueTime).toMatch(/^07:00/)
    })
  })
}
