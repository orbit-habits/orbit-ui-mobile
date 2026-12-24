import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import { createUntilSentence, openMoreTile, tileName } from './create-flow'

async function expectAddGeometry(scope: Locator, messages: typeof en | typeof ptBR) {
  const input = scope.getByRole('textbox', { name: messages.habits.form.checklistPlaceholder, exact: true })
  const add = scope.getByRole('button', { name: messages.common.add, exact: true })
  await expect(input).toBeVisible()
  await expect(add).toBeVisible()
  await expect(add).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const field = await input.evaluate((element) => {
    const root = element.closest('[data-input-root]')!.getBoundingClientRect()
    const bounds = element.getBoundingClientRect()
    return { right: bounds.right, rootRight: root.right, height: bounds.height, center: bounds.y + bounds.height / 2 }
  })
  const button = (await add.boundingBox())!
  expect(Math.abs(button.x - field.right), 'the add button ends the field on its line').toBeLessThanOrEqual(1)
  expect(button.x + button.width, 'the add button stays inside the field').toBeLessThanOrEqual(field.rootRight + 1)
  expect(field.height).toBeGreaterThanOrEqual(48)
  expect(button.width).toBeCloseTo(44, 1)
  expect(button.height).toBeCloseTo(44, 1)
  expect(button.y + button.height / 2).toBeCloseTo(field.center, 1)
}

async function openChecklistStep(scope: Locator, messages: typeof en | typeof ptBR) {
  await openMoreTile(scope, messages, tileName(messages.habits.form.checklist))
  await expect(scope.getByRole('heading', { name: messages.habits.flow.optional.checklist, exact: true })).toBeVisible()
}

for (const width of [320, 412, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    for (const mode of ['dark', 'light'] as const) {
      test.describe(`checklist add row at ${width}px in ${locale} ${mode}`, () => {
        test.use({ viewport: { width, height: 915 }, appLocale: locale, layoutProfile: { themePreference: mode } })
        const messages = locale === 'en' ? en : ptBR

        test('keeps the create field separate before and after keyboard additions', async ({ page }) => {
          const flow = await createUntilSentence(page, messages)
          await openChecklistStep(flow, messages)
          const input = flow.getByPlaceholder(messages.habits.form.checklistPlaceholder)
          const add = flow.getByRole('button', { name: messages.common.add, exact: true })
          await expect(add).toBeDisabled()
          await expectAddGeometry(flow, messages)
          await input.fill('Prepare coffee')
          await expect(add).toBeEnabled()
          await expectAddGeometry(flow, messages)
          await input.press('Enter')
          await expect(flow.getByRole('textbox', { name: messages.habits.form.checklistItemLabel.replace('{n}', '1'), exact: true })).toHaveValue('Prepare coffee')
          await expect(input).toHaveValue('')
          await expect(add).toBeDisabled()
          await expectAddGeometry(flow, messages)
        })

        test('keeps the populated detail field separate with disabled and enabled add states', async ({ page, context }) => {
          const habit = habitDetailSchema.parse({ ...makeHabitDetail(), checklistItems: [
            { text: 'Prepare coffee', isChecked: false }, { text: 'Wash cup', isChecked: true },
          ] })
          await context.route(
            (url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.get(habit.id),
            (route) => route.fulfill({ json: habit }),
          )
          await page.goto(`/habits/${habit.id}`)
          await page.getByRole('button', { name: messages.habits.editHabit }).click()
          const dialog = page.getByRole('dialog', { name: messages.habits.editHabit, exact: true })
          await openChecklistStep(dialog, messages)
          const input = dialog.getByPlaceholder(messages.habits.form.checklistPlaceholder)
          const add = dialog.getByRole('button', { name: messages.common.add, exact: true })
          await expect(dialog.getByRole('textbox', { name: messages.habits.form.checklistItemLabel.replace('{n}', '1'), exact: true })).toHaveValue('Prepare coffee')
          await expect(dialog.getByRole('textbox', { name: messages.habits.form.checklistItemLabel.replace('{n}', '2'), exact: true })).toHaveValue('Wash cup')
          await expect(add).toBeDisabled()
          await expectAddGeometry(dialog, messages)
          await input.fill('Next step')
          await expect(add).toBeEnabled()
          await expectAddGeometry(dialog, messages)
        })
      })
    }
  }
}
