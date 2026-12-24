import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import { openMoreTile, tileName } from './create-flow'
import { readReminderChipGeometry } from './habit-timing-geometry'

async function expectWholeCaption(caption: Locator, frame?: string) {
  const fits = await caption.evaluate((element, frame) => {
    const bounds = (frame ? element.closest(frame)! : element).getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element)
    return [...range.getClientRects()].every(line => line.left >= bounds.left - 1 && line.right <= bounds.right + 1)
  }, frame)
  expect(fits).toBe(true)
}

for (const locale of ['en', 'pt-BR'] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`timing levels in ${locale}/${colorScheme}`, () => {
      test.use({ appLocale: locale, colorScheme, layoutProfile: profileSchema.parse({ ...profileFixture, language: locale, themePreference: colorScheme }) })
      for (const width of [320, 1280]) {
        for (const textScale of [1, 2]) {
          test(`contains switch and chip paint at ${width}px and ${textScale} text`, async ({ page, context }) => {
            await page.setViewportSize({ width, height: 915 })
            const habit = habitDetailSchema.parse({
              ...makeHabitDetail(), dueTime: '08:00:00', dueEndTime: '09:00:00', reminderEnabled: true,
              reminderTimes: [0, 15, 30], scheduledReminders: [{ when: 'day_before', time: '18:00:00' }],
            })
            await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, (route) => route.fulfill({ json: habit }))
            await page.emulateMedia({ reducedMotion: 'reduce' })
            await page.goto('/habits/habit-1')
            await page.addStyleTag({ content: `html { font-size: ${16 * textScale}px; }` })
            const messages = locale === 'en' ? en : ptBR
            await page.getByRole('button', { name: messages.habits.editHabit }).click()
            const editor = page.getByRole('dialog', { name: messages.habits.editHabit, exact: true })
            await page.evaluate(() => document.fonts.ready)
            const { summary } = messages.habits.flow
            const { flow } = messages.habits
            const more = editor.getByRole('button', { name: flow.more, exact: true })
            await more.click()
            const tiles = editor.getByRole('group', { name: flow.more, exact: true })
            for (const label of [summary.time, summary.duration, summary.reminder]) {
              const tile = tiles.getByRole('button', { name: tileName(label) })
              await tile.scrollIntoViewIfNeeded()
              await expectWholeCaption(tile, '[data-flow-scroll]')
            }
            await tiles.getByRole('button', { name: tileName(summary.reminder) }).click()
            const timing = editor
            const add = timing.getByRole('button', { name: messages.habits.form.reminderAdd, exact: true })
            await expect(add).toHaveText(messages.habits.form.reminderAdd)
            await expectWholeCaption(add.locator('[data-slot="list-row-title"]'))
            const groups = timing.locator('[data-reminder-chips]')
            await expect(groups).toHaveCount(2)
            await expect(groups.nth(0).getByRole('button')).toHaveCount(habit.reminderTimes.length)
            await expect(groups.nth(1).getByRole('button')).toHaveCount(habit.scheduledReminders!.length)
            const chips = timing.locator('[data-reminder-chip]')
            const captions = await chips.allTextContents()
            for (const chip of await chips.all()) {
              const remove = chip.getByRole('button')
              await chip.scrollIntoViewIfNeeded()
              await remove.hover()
              const geometry = await remove.evaluate(readReminderChipGeometry)
              for (const edge of [geometry.left, geometry.right, geometry.top, geometry.bottom]) expect(edge).toBeGreaterThanOrEqual(8)
              expect(geometry.clipped).toBe(false)
              expect(geometry.fits).toBe(true)
            }
            await timing.getByRole('button', { name: messages.habits.flow.reminder.no, exact: true }).click()
            await openMoreTile(editor, messages, tileName(summary.reminder))
            await expect(groups).toHaveCount(0)
            await timing.getByRole('button', { name: messages.habits.flow.reminderKind.scheduled, exact: true }).click()
            await expect(groups).toHaveCount(2)
            await expect(groups.nth(0).getByRole('button')).toHaveCount(habit.reminderTimes.length)
            await expect(groups.nth(1).getByRole('button')).toHaveCount(habit.scheduledReminders!.length)
            await expect(chips).toHaveText(captions)
            await timing.getByRole('button', { name: messages.habits.flow.reminderKind.repeat, exact: true }).click()
            const allDay = timing.getByRole('switch', { name: messages.habits.form.repeatAllDay, exact: true })
            await allDay.scrollIntoViewIfNeeded()
            await allDay.hover()
            const edge = await allDay.evaluate(element => {
              const bounds = element.closest('[data-flow-scroll] > [role="presentation"]')!.getBoundingClientRect()
              const fill = element.querySelector('[data-press-fill]')!.getBoundingClientRect()
              const target = element.getBoundingClientRect()
              return { left: fill.left - bounds.left, right: bounds.right - fill.right, targetLeft: target.left - bounds.left, targetRight: bounds.right - target.right }
            })
            for (const inset of Object.values(edge)) expect(Math.abs(inset)).toBeLessThanOrEqual(1)
          })
        }
      }
    })
  }
}
