import type { Locator, Page } from '@playwright/test'
import { expect, test, WORDS } from './support'
import { openSignIn } from '../support/sign-in-entry'

type Words = (typeof WORDS)['en']

async function laterOnCalendarPrompt(page: Page, words: Words, ready: Locator) {
  const calendarPrompt = page.getByRole('dialog', { name: words.onboarding.wizard.calendarQuestion, exact: true })
  await expect(ready.or(calendarPrompt).first()).toBeVisible()
  if (await calendarPrompt.isVisible()) await calendarPrompt.getByRole('button', { name: words.common.later, exact: true }).click()
}

async function expectFieldError(field: Locator, text: string) {
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(field).toHaveAccessibleDescription(text)
  await expect(field).toBeFocused()
}

async function expectFieldClear(field: Locator) {
  await expect(field).not.toHaveAttribute('aria-invalid', 'true')
}

test.use({ viewport: { width: 390, height: 844 } })

for (const language of ['en', 'pt-BR'] as const) {
  const words = WORDS[language]

  test.describe(`a wrong field says it beside itself (${language})`, () => {
    test.use({ language })

    test('Start over with a wrong word, an empty name, an empty goal amount and an empty progress amount each mark their own field and take the focus', async ({ page }) => {
      test.setTimeout(180_000)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const goal = await page.request.post('/api/goals', { data: { title: 'Run 100 km', targetValue: 100, unit: 'km' } })
      expect(goal.ok()).toBe(true)
      const { id: goalId } = (await goal.json()) as { id: string }

      await page.goto('/profile/account')
      const startOver = page.getByRole('button', { name: words.profile.settingsRows.startOver, exact: true })
      await laterOnCalendarPrompt(page, words, startOver)
      await startOver.click()
      await page.getByRole('button', { name: words.profile.freshStart.reviewDeletion, exact: true }).click()
      const confirm = page.getByRole('textbox', { name: words.profile.freshStart.confirmInstruction, exact: true })
      await confirm.fill('orbti')
      await page.getByRole('button', { name: words.profile.freshStart.deleteData, exact: true }).click()
      await expectFieldError(confirm, words.profile.freshStart.confirmInstruction)
      await expect(confirm).toHaveValue('orbti')
      await expect(page.getByRole('alert').filter({ hasText: words.profile.freshStart.confirmInstruction })).toHaveCount(1)
      await confirm.press('Backspace')
      await expectFieldClear(confirm)
      await expect(page.getByRole('alert').filter({ hasText: words.profile.freshStart.confirmInstruction })).toHaveCount(0)
      await page.getByRole('button', { name: words.common.cancel, exact: true }).click()

      await page.getByRole('button', { name: new RegExp(words.profile.settingsRows.editName.split(':')[1]!.split(',')[0]!.trim()) }).click()
      const name = page.getByRole('textbox', { name: words.profile.editName.label, exact: true })
      await expect(name).toHaveAttribute('enterkeyhint', 'done')
      await expect(name).toHaveAttribute('name', 'name')
      await expect(name).toHaveAttribute('maxlength', '50')
      await name.fill('')
      await page.getByRole('button', { name: words.common.save, exact: true }).click()
      await expectFieldError(name, words.profile.editName.required)
      const nameError = page.getByRole('alert').filter({ hasText: words.profile.editName.required })
      const email = page.getByRole('dialog', { name: words.profile.editName.title, exact: true }).getByText(/@orbit\.test$/)
      const [errorBox, emailBox, nameBox] = await Promise.all([nameError.boundingBox(), email.boundingBox(), name.boundingBox()])
      expect(errorBox!.y).toBeGreaterThan(nameBox!.y)
      expect(errorBox!.y).toBeLessThan(emailBox!.y)
      await name.fill('Ana Clara')
      await expectFieldClear(name)
      await page.getByRole('button', { name: words.common.cancel, exact: true }).click()
      const discard = page.getByRole('button', { name: words.common.discard, exact: true })
      if (await discard.isVisible()) await discard.click()

      await page.goto('/progress/goals')
      await page.getByRole('button', { name: words.progressScreen.goals.createAction, exact: true }).click()
      const title = page.getByRole('textbox', { name: words.goals.form.title, exact: true })
      await expect(title).toHaveAttribute('enterkeyhint', 'next')
      await title.fill('Read 12 books')
      await title.press('Enter')
      const amount = page.getByRole('textbox', { name: words.goals.form.targetValueQuestion, exact: true })
      const unit = page.getByRole('textbox', { name: words.goals.form.unitQuestion, exact: true })
      await expect(amount).toHaveAttribute('enterkeyhint', 'next')
      await expect(unit).toHaveAttribute('enterkeyhint', 'next')
      await amount.fill('')
      await unit.fill('books')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expectFieldError(amount, words.goals.form.targetValueRequired)
      await amount.fill('12')
      await expectFieldClear(amount)

      await page.goto(`/progress/goals/${goalId}`)
      const update = page.getByRole('button', { name: words.goals.updateProgress, exact: true })
      await laterOnCalendarPrompt(page, words, update)
      await update.click()
      const progress = page.getByRole('textbox', { name: words.goals.form.progressQuestion, exact: true })
      const note = page.getByRole('textbox', { name: words.goals.progressNote, exact: true })
      await expect(progress).toHaveAttribute('enterkeyhint', 'done')
      await expect(note).toHaveAttribute('enterkeyhint', 'done')
      await progress.fill('')
      await page.getByRole('button', { name: words.common.save, exact: true }).click()
      await expectFieldError(progress, words.goals.form.progressValueInvalid)
      await progress.fill('7')
      await expectFieldClear(progress)
      await note.fill('Seven after the long run')
      await note.press('Enter')
      await expect(update).toBeVisible()
      await expect(progress).toHaveCount(0)
      const saved = await (await page.request.get(`/api/goals/${goalId}`)).json() as { currentValue: number }
      expect(saved.currentValue).toBe(7)
    })
  })

  test.describe(`a mistyped email domain gets a quiet offer (${language})`, () => {
    test.use({ language, person: 'signed-out' })

    test('maria@gmail.con and maria@gmial.com offer maria@gmail.com, a right or unknown domain offers nothing, and Continue sends to the typed address', async ({ page }) => {
      test.setTimeout(120_000)
      const addressOfThisRun = `maria.${language}.${Date.now()}@gmail.con`
      await openSignIn(page)
      const email = page.locator('input[name="email"]')
      await expect(email).toHaveAttribute('enterkeyhint', 'next')
      const offer = page.getByRole('button', { name: words.auth.emailSuggestionUse, exact: true })
      const line = (address: string) => page.getByText(words.auth.emailSuggestion.replace('{email}', address), { exact: true })

      for (const typed of ['maria@gmail.con', 'maria@gmial.com']) {
        await email.fill(typed)
        await expect(line('maria@gmail.com')).toBeVisible()
        await expect(offer).toBeVisible()
      }
      await offer.click()
      await expect(email).toHaveValue('maria@gmail.com')
      await expect(email).toBeFocused()
      await expect(offer).toHaveCount(0)

      for (const typed of ['maria@gmail.com', 'ana@empresa.com.br']) {
        await email.fill(typed)
        await expect(offer).toHaveCount(0)
        await expect(page.getByText(words.auth.emailSuggestion.split('{email}')[0]!)).toHaveCount(0)
      }

      await email.fill(addressOfThisRun)
      await expect(line(addressOfThisRun.replace('.con', '.com'))).toBeVisible()
      await email.press('Enter')
      await expect(page.getByRole('heading', { name: words.auth.verificationCode, exact: true })).toBeVisible({ timeout: 30_000 })
      await expect(page.getByText(addressOfThisRun)).toBeVisible()
    })
  })
}
