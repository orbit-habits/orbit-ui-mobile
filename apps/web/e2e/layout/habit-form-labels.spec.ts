import { setLayoutFixtureSession } from './profile-session'
import { expect, type BrowserContext, type Locator } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import messages from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema, habitMetricsSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'

const { flow, form } = messages.habits
type OptionalId = keyof typeof flow.optional
const MORE_ROWS: readonly OptionalId[] = ['description', 'checklist', 'subHabits', 'avoid', 'parent', 'tags', 'goals', 'endDate']

const startsWith = (text: string) => new RegExp(`^${text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
const left = (control: Locator) => control.evaluate((element) => element.getBoundingClientRect().left)

async function assertMoreRows(scope: Locator, required: readonly OptionalId[]) {
  const list = scope.getByRole('list', { name: flow.more, exact: true })
  await expect(list).toBeVisible()
  const rows = list.locator('[data-question-row]')
  const present: OptionalId[] = []
  for (const id of MORE_ROWS) {
    const match = rows.filter({ hasText: startsWith(flow.optional[id]) })
    expect(await match.count(), id).toBeLessThanOrEqual(1)
    if (await match.count() === 1) present.push(id)
  }
  for (const id of required) expect(present, id).toContain(id)
  await expect(rows).toHaveCount(present.length)
  const edge = await left(rows.first())
  const right = await rows.first().evaluate((element) => element.getBoundingClientRect().right)
  let previousBottom = -Infinity
  let style: { size: string; weight: string; color: string; inset: number } | null = null
  for (const id of present) {
    const row = rows.filter({ hasText: startsWith(flow.optional[id]) })
    await expect(row).toBeVisible()
    const bounds = (await row.boundingBox())!
    expect(bounds.x, id).toBeCloseTo(edge, 1)
    expect(bounds.x + bounds.width, id).toBeCloseTo(right, 1)
    expect(bounds.y, id).toBeGreaterThanOrEqual(previousBottom - 1)
    previousBottom = bounds.y + bounds.height
    const read = await row.evaluate((element, question) => {
      const text = [...element.querySelectorAll('*')].find((node) => node.children.length === 0 && node.textContent === question)!
      const computed = getComputedStyle(text)
      return { size: computed.fontSize, weight: computed.fontWeight, color: computed.color, inset: text.getBoundingClientRect().left - element.getBoundingClientRect().left }
    }, flow.optional[id])
    style ??= read
    expect(read.size, id).toBe(style.size)
    expect(read.weight, id).toBe(style.weight)
    expect(read.color, id).toBe(style.color)
    expect(read.inset, id).toBeCloseTo(style.inset, 1)
  }
  return { edge, present }
}

async function assertFieldColumn(scope: Locator, edge: number) {
  const back = scope.getByRole('button', { name: flow.back, exact: true })
  const rows = scope.getByRole('list', { name: flow.more, exact: true }).locator('[data-question-row]')
  await rows.filter({ hasText: startsWith(flow.optional.description) }).click()
  const description = scope.getByRole('textbox', { name: flow.optional.description, exact: true })
  await expect(description).toHaveCount(1)
  await expect(description).toBeVisible()
  await expect(description).toHaveAttribute('maxlength', '10000')
  expect(await left(description.locator('xpath=ancestor::div[@data-input-root]'))).toBeCloseTo(edge, 1)
  await back.click()
  await expect(rows.first()).toBeVisible()
  const endDateRow = rows.filter({ hasText: startsWith(flow.optional.endDate) })
  if (await endDateRow.count() === 0) return
  await endDateRow.click()
  expect(await left(scope.getByRole('button', { name: startsWith(`${form.endDateQuestion},`) }))).toBeCloseTo(edge, 1)
  await back.click()
  await expect(rows.first()).toBeVisible()
}

const metrics = habitMetricsSchema.parse({
  currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 100,
  monthlyCompletionRate: 100, totalCompletions: 1, lastCompletedDate: null,
})

async function signIn(context: BrowserContext) {
  await context.addCookies([{ name: 'i18n_locale', value: 'pt-BR', url: LAYOUT_ORIGIN }])
  await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profileSchema.parse({ ...profileFixture, language: 'pt-BR', hasProAccess: true }) }])
}

for (const width of [412, 1352]) {
  test.describe(`habit More list in the guided flow at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 }, guidedFlows: true })

    test('aligns the create rows and their fields after a habit repeat', async ({ page, context }) => {
      await signIn(context)
      await page.goto('/habits/new')
      const screen = page.locator('[data-habit-create-screen]')
      const button = (name: string) => screen.getByRole('button', { name, exact: true })
      const summaryChip = (label: string) => screen.getByRole('button', { name: startsWith(`${label}, `) })
      await screen.getByRole('textbox', { name: flow.what.label, exact: true }).fill('Ler um livro')
      await button(flow.continue).click()
      await screen.getByRole('group', { name: flow.when.question, exact: true }).getByRole('button', { name: flow.when.noDate, exact: true }).click()
      await summaryChip(flow.summary.when).click()
      await screen.getByRole('group', { name: flow.when.question, exact: true }).getByRole('button', { name: flow.when.today, exact: true }).click()
      await summaryChip(flow.summary.type).click()
      await screen.getByRole('radiogroup', { name: form.itemType, exact: true }).getByRole('radio', { name: new RegExp(form.typeHabit) }).click()
      await summaryChip(flow.summary.when).click()
      await button(flow.continue).click()
      await button(flow.more).click()
      await page.evaluate(() => document.fonts.ready)
      await expect(screen.getByRole('heading', { name: flow.more, exact: true })).toHaveCSS('font-size', '22px')
      const { edge } = await assertMoreRows(screen, ['description', 'checklist', 'subHabits', 'avoid', 'tags', 'goals', 'endDate'])
      await assertFieldColumn(screen, edge)
      await assertMoreRows(screen, ['description', 'endDate'])
    })

    for (const dueTime of [null, '08:00:00']) {
      test(`aligns the editor rows, fields and labels with time ${dueTime ?? 'unset'}`, async ({ page, context }) => {
        await signIn(context)
        const habit = habitDetailSchema.parse({
          ...makeHabitDetail(), dueTime,
          checklistItems: [{ text: 'Preparar a água', isChecked: false }],
        })
        await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, (route) => route.fulfill({ json: habit }))
        await context.route(`${LAYOUT_ORIGIN}${API.habits.logs(habit.id)}`, (route) => route.fulfill({ json: [] }))
        await context.route(`${LAYOUT_ORIGIN}${API.habits.metrics(habit.id)}`, (route) => route.fulfill({ json: metrics }))
        await page.goto(`/habits/${habit.id}`)
        await page.getByRole('button', { name: messages.habits.editHabit, exact: true }).click()
        const editor = page.getByRole('dialog', { name: messages.habits.editHabit, exact: true })
        const durationChip = editor.getByRole('button', { name: startsWith(`${flow.summary.duration}, `) })
        if (dueTime) {
          await durationChip.click()
          const label = editor.locator('label').filter({ hasText: form.dueEndTime })
          const input = editor.getByRole('textbox', { name: form.dueEndTime, exact: true })
          await expect(label).toHaveCount(1)
          await expect(label).toHaveCSS('font-size', '14px')
          await expect(label).toHaveCSS('font-weight', '500')
          expect(await left(label)).toBeCloseTo(await left(input), 1)
          await editor.getByRole('button', { name: flow.continue, exact: true }).click()
        } else {
          await expect(editor.getByRole('button', { name: startsWith(`${flow.summary.time}, `) })).toBeVisible()
          await expect(durationChip).toHaveCount(0)
        }
        await editor.getByRole('button', { name: flow.more, exact: true }).click()
        await page.evaluate(() => document.fonts.ready)
        const { edge } = await assertMoreRows(editor, ['description', 'checklist', 'tags', 'goals'])
        await assertFieldColumn(editor, edge)
        await assertMoreRows(editor, ['description', 'checklist', 'tags', 'goals'])
      })
    }
  })
}
