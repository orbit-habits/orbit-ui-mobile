import { setLayoutFixtureSession } from './profile-session'
import { expect, type BrowserContext, type Locator } from '@playwright/test'
import { test } from './layout-test'
import { createUntilSentence, startsWith, tileName } from './create-flow'
import { API } from '@orbit/shared/api'
import messages from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema, habitMetricsSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'

const { flow, form } = messages.habits
type TileId = 'description' | 'checklist' | 'subHabits' | 'avoid' | 'parent' | 'tags' | 'goals' | 'endDate'
const TILE_NAMES: Readonly<Record<TileId, string>> = {
  description: form.description, checklist: form.checklist, subHabits: messages.habits.detail.inside, avoid: form.avoidGroup,
  parent: flow.optional.parentRow, tags: form.tags, goals: form.goals, endDate: form.ending,
}

const left = (control: Locator) => control.evaluate((element) => element.getBoundingClientRect().left)

async function assertMoreTiles(scope: Locator, required: readonly TileId[]) {
  const group = scope.getByRole('group', { name: flow.more, exact: true })
  await expect(group).toBeVisible()
  const tiles = group.getByRole('button')
  const names = await tiles.evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-label') ?? ''))
  for (const id of required) expect(names.some((name) => tileName(TILE_NAMES[id]).test(name)), TILE_NAMES[id]).toBe(true)
  expect(new Set(names).size, 'one tile for each option').toBe(names.length)
  const read = await tiles.evaluateAll((elements) => elements.map((element) => {
    const box = element.getBoundingClientRect()
    const label = element.querySelector('span:not(.k-pic)')!
    const computed = getComputedStyle(label)
    return { x: box.left, y: box.top, width: box.width, height: box.height, size: computed.fontSize, weight: computed.fontWeight, color: computed.color, whole: label.scrollWidth <= label.clientWidth + 1 }
  }))
  const edge = (await group.boundingBox())!.x
  const columns = [...new Set(read.map((tile) => Math.round(tile.x)))].sort((a, b) => a - b)
  expect(columns.length, 'the tiles stand in two or three columns').toBeLessThanOrEqual(3)
  expect(columns[0]!, 'the first column starts at the screen column').toBeCloseTo(edge, 0)
  const first = read[0]!
  for (const [index, tile] of read.entries()) {
    expect(tile.width, names[index]).toBeCloseTo(first.width, 1)
    expect(tile.height, names[index]).toBeCloseTo(first.height, 1)
    expect(tile.height, names[index]).toBeGreaterThanOrEqual(44)
    expect(tile.size, names[index]).toBe(first.size)
    expect(tile.weight, names[index]).toBe(first.weight)
    expect(tile.color, names[index]).toBe(first.color)
    expect(tile.whole, `${names[index]} shows whole`).toBe(true)
    const above = read.slice(0, index).filter((other) => Math.round(other.x) === Math.round(tile.x))
    for (const other of above) expect(tile.y, names[index]).toBeGreaterThanOrEqual(other.y + other.height - 1)
  }
  return { edge, names }
}

async function assertFieldColumn(scope: Locator, edge: number) {
  const back = scope.getByRole('button', { name: flow.back, exact: true })
  const tiles = scope.getByRole('group', { name: flow.more, exact: true })
  await tiles.getByRole('button', { name: tileName(form.description) }).click()
  const description = scope.getByRole('textbox', { name: form.description, exact: true })
  await expect(description).toHaveCount(1)
  await expect(description).toBeVisible()
  await expect(description).toHaveAttribute('maxlength', '10000')
  expect(await left(description.locator('xpath=ancestor::div[@data-input-root]'))).toBeCloseTo(edge, 1)
  await back.click()
  await expect(tiles).toBeVisible()
  const endDate = tiles.getByRole('button', { name: tileName(form.ending) })
  if (await endDate.count() === 0) return
  await endDate.click()
  expect(await left(scope.getByRole('radiogroup', { name: flow.optional.endDate, exact: true }).getByRole('radio').first())).toBeCloseTo(edge, 1)
  await back.click()
  await expect(tiles).toBeVisible()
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
    test.use({ viewport: { width, height: 915 } })

    test('aligns the create tiles and their fields after a habit repeat', async ({ page, context }) => {
      await signIn(context)
      const screen = await createUntilSentence(page, messages, 'Ler um livro')
      const button = (name: string) => screen.getByRole('button', { name, exact: true })
      await screen.getByRole('button', { name: messages.habits.sentence.change.replace('{text}', messages.habits.sentence.noDate), exact: true }).click()
      await screen.getByRole('radio', { name: startsWith(flow.when.today) }).click()
      await screen.locator('button', { hasText: flow.time.none }).click()
      await button(flow.more).click()
      await page.evaluate(() => document.fonts.ready)
      const { edge } = await assertMoreTiles(screen, ['description', 'checklist', 'subHabits', 'tags', 'goals', 'endDate'])
      await assertFieldColumn(screen, edge)
      await assertMoreTiles(screen, ['description', 'endDate'])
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
        const tiles = editor.getByRole('group', { name: flow.more, exact: true })
        await editor.getByRole('button', { name: flow.more, exact: true }).click()
        await expect(tiles.getByRole('button', { name: tileName(flow.summary.duration) })).toHaveCount(dueTime ? 1 : 0)
        await expect(tiles.getByRole('button', { name: tileName(flow.summary.time) })).toHaveCount(1)
        if (dueTime) {
          await tiles.getByRole('button', { name: tileName(flow.summary.duration) }).click()
          const group = editor.getByRole('radiogroup', { name: flow.duration.question, exact: true })
          await expect(group).toBeVisible()
          const box = (await group.boundingBox())!
          expect(await left(group.getByRole('radio').first())).toBeCloseTo(box.x, 1)
          await editor.getByRole('button', { name: flow.back, exact: true }).click()
        }
        await page.evaluate(() => document.fonts.ready)
        const { edge } = await assertMoreTiles(editor, ['description', 'checklist', 'tags', 'goals'])
        await assertFieldColumn(editor, edge)
        await assertMoreTiles(editor, ['description', 'checklist', 'tags', 'goals'])
      })
    }
  })
}
