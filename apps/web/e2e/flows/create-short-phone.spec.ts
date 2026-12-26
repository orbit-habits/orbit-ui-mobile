import type { Locator, Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { settleAnimations } from '../layout/settle-animations'
import { expect, expectWholeSentenceSeen, test } from './support'

const KEYBOARD_OPEN_VIEWPORT = { width: 360, height: 341 }
const SHORT_PHONE_VIEWPORT = { width: 360, height: 640 }

async function expectInsideWindow(page: Page, control: Locator, name: string) {
  await expect(control, name).toBeVisible()
  // WHY: the desk slides up 60px for .42s when a step opens, and a fast run measured the Continue arrow below the window at its start. https://github.com/orbit-habits/orbit-tickets/issues/3125
  await page.getByRole('main').evaluate(settleAnimations)
  const box = (await control.boundingBox())!
  const window = page.viewportSize()!
  expect(box.y, `${name}: top edge`).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height, `${name}: bottom edge`).toBeLessThanOrEqual(window.height)
  expect(box.x, `${name}: left edge`).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width, `${name}: right edge`).toBeLessThanOrEqual(window.width)
}

async function expectEveryDeskControlInside(page: Page, change: string) {
  const main = page.getByRole('main')
  const buttons = main.getByRole('button').or(main.getByRole('checkbox'))
  const prefix = change.split('{')[0] ?? ''
  const count = await buttons.count()
  expect(count).toBeGreaterThan(0)
  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index)
    const name = (await button.getAttribute('aria-label')) ?? (await button.innerText())
    if (!name.startsWith(prefix)) await expectInsideWindow(page, button, name)
  }
}

for (const [language, words, phrase, marks, expectedTitle, time] of [
  ['en', en, 'Read ten pages every day at 9pm', ['every day', 'at 9pm'], 'Read ten pages', '21:00'],
  ['pt-BR', ptBR, 'Ler dez páginas todo dia às 21h', ['todo dia', 'às 21h'], 'Ler dez páginas', '21:00'],
] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`keeps the field, the understood chips and each control whole in the 360x341 create flow (${language})`, async ({ page }) => {
      await page.setViewportSize(KEYBOARD_OPEN_VIEWPORT)
      await page.goto('/habits/new')

      const field = page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true })
      await expect(field).toBeVisible()
      await field.fill(phrase)

      const understood = page.getByRole('list', { name: words.habits.form.understood, exact: true })
      for (const mark of marks) {
        await expectInsideWindow(page, understood.getByRole('listitem').filter({ hasText: mark }), mark)
      }
      await expectInsideWindow(page, field, 'the field')
      const next = page.getByRole('button', { name: words.habits.flow.continue, exact: true })
      await expectInsideWindow(page, next, words.habits.flow.continue)

      await next.click()
      await expect(page.getByRole('heading', { name: words.habits.flow.reminder.question.replace('{time}', time), exact: true })).toBeVisible()
      await expectInsideWindow(page, page.getByRole('checkbox', { name: words.habits.flow.reminder.no, exact: true }), words.habits.flow.reminder.no)
      await expectInsideWindow(page, page.getByRole('button', { name: words.habits.sentence.otherReminders, exact: true }), words.habits.sentence.otherReminders)
      await expectEveryDeskControlInside(page, words.habits.sentence.change)

      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(page.getByRole('heading', { name: words.habits.flow.confirm.question, exact: true })).toBeVisible()
      await expectEveryDeskControlInside(page, words.habits.sentence.change)
      await expectWholeSentenceSeen(page, page.locator('[data-screen="sentence"] .k-mid'))

      await page.setViewportSize(SHORT_PHONE_VIEWPORT)
      const more = page.getByRole('button', { name: words.habits.flow.more, exact: true })
      const createButton = page.getByRole('button', { name: words.habits.createHabit, exact: true })
      await expectInsideWindow(page, more, words.habits.flow.more)
      await expectInsideWindow(page, createButton, words.habits.createHabit)
      const sentenceBox = (await page.getByRole('button', { name: new RegExp(`^${words.habits.sentence.change.split('{')[0]}`) }).last().boundingBox())!
      expect(sentenceBox.y + sentenceBox.height, 'the last word of the sentence stays above the buttons').toBeLessThanOrEqual((await createButton.boundingBox())!.y)

      await createButton.click()
      await page.getByRole('button', { name: words.result.seeToday, exact: true }).click()
      await expect(page.getByText(expectedTitle).first()).toBeVisible()
    })
  })
}
