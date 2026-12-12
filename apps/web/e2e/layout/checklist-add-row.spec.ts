import { expect, type Locator, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'

async function expectAddGeometry(scope: Locator, messages: typeof en | typeof ptBR) {
  const input = scope.getByRole('textbox', { name: messages.habits.form.checklistPlaceholder, exact: true })
  const add = scope.getByRole('button', { name: messages.common.add, exact: true })
  await expect(input).toBeVisible()
  await expect(add).toBeVisible()
  await expect(add).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(add).toHaveCSS('box-shadow', /inset/)
  await expect(add).toHaveCSS('border-radius', '16px')
  const field = await input.evaluate((element) => {
    const perimeter = element.closest('[data-focus-perimeter]')!
    const bounds = perimeter.getBoundingClientRect()
    const style = getComputedStyle(perimeter)
    return { right: bounds.right, height: bounds.height, center: bounds.y + bounds.height / 2, radii: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius] }
  })
  const button = (await add.boundingBox())!
  expect(button.x - field.right).toBeCloseTo(12, 1)
  expect(field.radii).toEqual(['16px', '16px', '16px', '16px'])
  expect(field.height).toBeCloseTo(56, 1)
  expect(button.width).toBeCloseTo(56, 1)
  expect(button.height).toBeCloseTo(56, 1)
  expect(button.y + button.height / 2).toBeCloseTo(field.center, 1)
}

async function openChecklistStep(page: Page, scope: Locator, messages: typeof en | typeof ptBR) {
  const question = messages.habits.flow.optional.checklist.replace('?', '\\?')
  await scope.getByRole('button', { name: messages.habits.flow.more, exact: true }).click()
  await scope.getByRole('button', { name: new RegExp(`^${question}`) }).click()
  await expect(page.locator('[data-question-flow]')).toHaveAttribute('data-step', 'optional:checklist')
  await page.mouse.move(0, 0)
}

for (const width of [320, 412, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    for (const mode of ['dark', 'light'] as const) {
      test.describe(`checklist add row at ${width}px in ${locale} ${mode}`, () => {
        test.use({ viewport: { width, height: 915 }, appLocale: locale, layoutProfile: { themePreference: mode }, guidedFlows: true })
        const messages = locale === 'en' ? en : ptBR

        test('keeps the create field separate before and after keyboard additions', async ({ page }) => {
          await page.goto('/habits/new')
          await page.getByRole('textbox', { name: messages.habits.flow.what.label, exact: true }).fill('Pack the bag')
          await page.getByRole('button', { name: messages.habits.flow.continue, exact: true }).click()
          await page.getByRole('button', { name: messages.habits.flow.when.noDate, exact: true }).click()
          const flow = page.locator('[data-question-flow]')
          await openChecklistStep(page, flow, messages)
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
          await openChecklistStep(page, dialog, messages)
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
