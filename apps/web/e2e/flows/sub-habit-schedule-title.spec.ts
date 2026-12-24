import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, finishCreate, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })
test.setTimeout(240_000)

const CASES = [
  {
    language: 'pt-BR',
    words: ptBR,
    parentPhrase: 'treino 3 vezes por semana',
    parentTitle: 'treino',
    subPhrase: 'alongar todo dia às 7h',
    subTitle: 'alongar',
    expectedTime: /07:00/,
  },
  {
    language: 'en',
    words: en,
    parentPhrase: 'workout 3 times a week',
    parentTitle: 'workout',
    subPhrase: 'stretch every day at 7am',
    subTitle: 'stretch',
    expectedTime: /0?7:00(?:\s*AM)?/i,
  },
] as const

for (const { language, words, parentPhrase, parentTitle, subPhrase, subTitle, expectedTime } of CASES) {
  test.describe(language, () => {
    test.use({ language })

    test(`a sub-habit drops the schedule words that the person typed and keeps the schedule (${language})`, async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/')
      await expect(page.getByRole('radio', { name: words.habits.viewAll, exact: true })).toBeVisible()

      const create = page.getByRole('button', { name: words.nav.createHabit, exact: true })
        .or(page.getByRole('button', { name: words.habits.createManually, exact: true }))
      await create.first().click()

      await page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill(parentPhrase)
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await finishCreate(page, words, words.habits.createHabit)
      await page.getByRole('button', { name: words.habits.createHabit, exact: true }).click()
      await page.getByRole('button', { name: words.result.seeToday, exact: true }).click()

      await page.getByRole('radio', { name: words.habits.viewAll, exact: true }).click()
      await page.getByText(parentTitle, { exact: true }).first().click()
      await expect(page).toHaveURL(/\/habits\//)

      await page.getByRole('button', { name: words.habits.detail.addSubHabit }).click()
      await page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill(subPhrase)
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await finishCreate(page, words, words.common.create)
      await page.getByRole('button', { name: words.common.create, exact: true }).click()

      const children = page.getByTestId('detail-children')
      await expect(children).toBeVisible()
      await expect(children.getByText(subPhrase)).toHaveCount(0)
      const subRow = children.getByTestId('detail-child-row').filter({ hasText: subTitle })
      await expect(subRow).toBeVisible()

      await subRow.getByText(subTitle, { exact: true }).click()
      await expect(page).toHaveURL(/\/habits\/[^/?]+\?.*parent=/)
      expect(page.url()).not.toContain('optimistic-')
      await expect(page.getByRole('heading', { level: 1, name: subTitle, exact: true })).toBeVisible()
      const header = page.locator('header').filter({ has: page.getByRole('heading', { level: 1, name: subTitle, exact: true }) })
      await expect(header).toContainText(words.habits.frequency.everyDay)
      await expect(header).toContainText(expectedTime)
    })
  })
}
