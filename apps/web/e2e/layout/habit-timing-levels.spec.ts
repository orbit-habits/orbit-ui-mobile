import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import { tileName } from './create-flow'

async function expectWholeCaption(caption: Locator) {
  const fits = await caption.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element)
    return [...range.getClientRects()].every((line) => line.left >= bounds.left - 1 && line.right <= bounds.right + 1)
  })
  expect(fits).toBe(true)
}

test.use({ appLocale: 'en', colorScheme: 'light', layoutProfile: profileSchema.parse({ ...profileFixture, language: 'en', themePreference: 'light' }) })

for (const width of [360, 1280]) {
  test(`The edit of a habit shows its saved time, duration and reminders whole at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 915 })
    const habit = habitDetailSchema.parse({
      ...makeHabitDetail(), dueTime: '08:00:00', dueEndTime: '09:00:00', reminderEnabled: true, reminderTimes: [0, 15, 30],
    })
    await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, (route) => route.fulfill({ json: habit }))
    await page.goto('/habits/habit-1')
    await page.getByRole('button', { name: en.habits.editHabit }).click()
    const editor = page.getByRole('dialog', { name: en.habits.editHabit, exact: true })
    const { summary, more } = en.habits.flow
    const beside = width >= 1024
    if (!beside) await editor.getByRole('button', { name: more, exact: true }).click()
    const tiles = editor.getByRole('group', { name: more, exact: true })
    for (const label of [summary.time, summary.duration, summary.reminder]) {
      const tile = tiles.getByRole('button', { name: tileName(label) })
      await tile.scrollIntoViewIfNeeded()
      await expectWholeCaption(tile)
    }
    await tiles.getByRole('button', { name: tileName(summary.reminder) }).click()
    await expect(editor.getByRole('group', { name: en.habits.sentence.reminderChoices }).getByRole('checkbox', { checked: true })).toHaveCount(habit.reminderTimes.length)
  })
}
