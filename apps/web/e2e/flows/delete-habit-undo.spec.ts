import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

const CASES = [
  { language: 'en', words: en },
  { language: 'pt-BR', words: ptBR },
] as const

for (const { language, words } of CASES) {
  test.describe(language, () => {
    test.use({ language })

    test(`a second delete replaces Restored with Undo at once, while two messages with buttons still wait in line (${language})`, async ({ page, today }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      for (const title of ['Habit 1', 'Habit 2']) {
        const created = await page.request.post('/api/habits', {
          data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 },
        })
        expect(created.ok()).toBe(true)
      }

      await page.goto('/')
      const row = (title: string) => page.getByRole('list', { name: words.today.dial.label, exact: true }).getByRole('button', { name: title, exact: true })
      const deleteHabit = async (title: string) => {
        await expect(async () => {
          await today.bringToFront(title)
          await today.openOptions()
          await expect(page.getByRole('menuitem', { name: words.habits.actions.delete })).toBeVisible({ timeout: 2_000 })
        }).toPass({ timeout: 20_000 })
        await page.getByRole('menuitem', { name: words.habits.actions.delete }).click()
        await page.getByRole('dialog', { name: words.habits.deleteConfirmTitle }).getByRole('button', { name: words.habits.deleteHabit }).click()
        await expect(row(title)).toHaveCount(0)
      }

      await deleteHabit('Habit 1')
      await expect(page.getByRole('group', { name: words.undo.habitDeleted })).toBeVisible()
      await page.getByRole('button', { name: words.undo.action }).click()
      await expect(row('Habit 1')).toBeVisible()
      await expect(page.getByRole('group', { name: words.undo.restored })).toBeVisible()

      await deleteHabit('Habit 1')
      await expect(page.getByRole('group', { name: words.undo.habitDeleted })).toBeVisible({ timeout: 2_000 })
      await expect(page.getByRole('button', { name: words.undo.action })).toBeVisible({ timeout: 2_000 })
      await expect(page.getByRole('group', { name: words.undo.restored })).toHaveCount(0)

      await today.bringToFront('Habit 2')
      await page.getByRole('button', { name: words.habits.actions.skip, exact: true }).click()
      await expect(row('Habit 2')).toHaveCount(0)
      await expect(page.getByRole('group', { name: words.undo.habitDeleted })).toBeVisible()
      await expect(page.getByRole('group', { name: words.undo.habitSkipped })).toHaveCount(0)

      await page.getByRole('button', { name: words.undo.action }).click()
      await expect(page.getByRole('group', { name: words.undo.habitSkipped })).toBeVisible()
      await expect(row('Habit 1')).toBeVisible()
    })

    test(`a delete on the habit page goes to Today with its undo (${language})`, async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const created = await page.request.post('/api/habits', { data: { title: 'Habit 1', frequencyUnit: 'Day', frequencyQuantity: 1 } })
      const { id } = await created.json()

      await page.goto(`/habits/${id}`)
      await page.getByRole('button', { name: words.habits.deleteHabit }).click()
      await page.getByRole('dialog', { name: words.habits.deleteConfirmTitle }).getByRole('button', { name: words.habits.deleteHabit }).click()

      await expect(page).toHaveURL(/\/\?date=/)
      await expect(page.getByRole('group', { name: words.undo.habitDeleted })).toBeVisible()
      await page.getByRole('button', { name: words.undo.action }).click()
      await expect(page.getByRole('list', { name: words.today.dial.label, exact: true }).getByRole('button', { name: 'Habit 1', exact: true })).toBeVisible()
    })
  })
}
