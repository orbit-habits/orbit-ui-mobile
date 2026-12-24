import { settleAnimations } from './settle-animations'
import { setHabitTextScale } from './subhabit-indent-geometry'
import { setLayoutFixtureSession } from './profile-session'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { openTodayView } from './today-views'
import { LAYOUT_FIXED_TIME } from './clock.mjs'
import { inspectFocusedControlRings as inspectFocusedRing, readOutlineVisibility } from './focus-indicators'

const selectedDate = LAYOUT_FIXED_TIME.slice(0, 10)

for (const locale of ['en', 'pt-BR'] as const) {
for (const mode of ['dark', 'light'] as const) {
  test.describe(`Hoje proactive line in ${mode} and ${locale}`, () => {
    test.use({ appLocale: locale, layoutProfile: { themePreference: mode } })

    for (const width of [320, 412, 600, 840, 1024, 1352]) {
      for (const textScale of width === 320 ? [1, 2] : [1]) {
        test(`keeps the fill inset and the focus ring visible at ${width}px with ${textScale} text scale`, async ({ page, context }) => {
          await page.setViewportSize({ width, height: 915 })
          const habits = Array.from({ length: 12 }, (_, position) => makeHabitScheduleItem({
            id: `proactive-line-habit-${position}`, title: `Caminhar pela praça ${position + 1}`, position, children: [], hasSubHabits: false,
            scheduledDates: [selectedDate],
          }))
          await setLayoutFixtureSession(context, [{ path: API.habits.list, body: { ...emptyHabitsPageFixture, items: habits, totalCount: habits.length } }])
          await context.route(`${LAYOUT_ORIGIN}${API.habits.count}`, (route) => route.fulfill({ json: { count: habits.length } }))
          const proactive = createMockProactiveItem({
            text: 'Sua rotina mudou. Vamos conversar?', localDate: selectedDate,
          })
          await setLayoutFixtureSession(context, [{ path: API.proactive.current, body: proactive }])
          await page.goto('/')
          await expect(page.locator('.today-quiet-line')).toBeVisible()
          await openTodayView(page, locale === 'en' ? en : ptBR, 'all')
          const line = page.locator('.today-quiet-line')
          await expect(line).toBeVisible()
          await expect(page.locator('.today-quiet-sentence')).toHaveText(proactive.text)
          await expect(page.getByTestId('habit-row')).toHaveCount(habits.length)
          const firstHabitRow = page.getByTestId('habit-row').first()
          await expect(firstHabitRow).toHaveAttribute('data-habit-title', habits[0]!.title)
          const firstHabitTitle = firstHabitRow.locator('[data-personal-text]')
          await expect(firstHabitTitle).toHaveCount(1)
          await expect(firstHabitTitle).toHaveText(habits[0]!.title)
          await expect(firstHabitTitle).toBeVisible()
          await setHabitTextScale(page, textScale, habits.map((habit) => habit.title))
          await page.evaluate(async (scale) => {
            const sentence = document.querySelector<HTMLElement>('.today-quiet-sentence')!
            sentence.style.fontSize = `${Number.parseFloat(getComputedStyle(sentence).fontSize) * scale}px`
            await document.fonts.ready
          }, textScale)
          await page.evaluate(settleAnimations, undefined)
          await line.focus()
          await page.keyboard.press('Shift+Tab')
          await page.keyboard.press('Tab')
          await expect(line).toBeFocused()
          const focus = await inspectFocusedRing(page)
          expect(focus?.focusVisible).toBe(true)
          expect(focus?.indicators).toHaveLength(1)
          expect(await readOutlineVisibility(line)).toMatchObject({ visible: true, clippedBy: [] })

          await page.evaluate(settleAnimations, undefined)
          const geometry = await line.evaluate((element) => {
            const scroller = element.closest<HTMLElement>('[data-shell-scroller]')!
            const scrollerBounds = scroller.getBoundingClientRect()
            const left = scrollerBounds.left + scroller.clientLeft
            const top = scrollerBounds.top + scroller.clientTop
            const bounds = element.getBoundingClientRect()
            const style = getComputedStyle(element)
            const extent = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset)
            const sentence = element.querySelector<HTMLElement>('.today-quiet-sentence')!
            const sentenceBounds = sentence.getBoundingClientRect()
            const dateRow = document.querySelector('[data-today-date-row]')!
            const date = dateRow.querySelector('[data-today-date]')!.getBoundingClientRect()
            const column = dateRow.getBoundingClientRect()
            const firstHabitRow = document.querySelector('[data-testid="habit-row"]')!
            const title = firstHabitRow.querySelector('[data-personal-text]')!
            return {
              client: { left, right: left + scroller.clientWidth, top, bottom: top + scroller.clientHeight },
              line: { left: bounds.left, right: bounds.right, height: bounds.height },
              outline: { left: bounds.left - extent, right: bounds.right + extent,
                top: bounds.top - extent, bottom: bounds.bottom + extent },
              lineToDate: dateRow.getBoundingClientRect().top - bounds.bottom,
              sentenceLeft: sentenceBounds.left, dateCenter: (date.left + date.right) / 2,
              columnCenter: (column.left + column.right) / 2,
              titleLeft: title.getBoundingClientRect().left,
              sentenceHeight: sentenceBounds.height,
              lineHeight: Number.parseFloat(getComputedStyle(sentence).lineHeight),
            }
          })
          expect(geometry.lineToDate).toBeCloseTo(24 * textScale, 1)
          expect.soft(geometry.line.left - geometry.client.left).toBeCloseTo(16, 1)
          expect.soft(geometry.client.right - geometry.line.right).toBeCloseTo(16, 1)
          expect.soft(geometry.outline.left).toBeGreaterThanOrEqual(geometry.client.left)
          expect.soft(geometry.outline.right).toBeLessThanOrEqual(geometry.client.right)
          expect.soft(geometry.outline.top).toBeGreaterThanOrEqual(geometry.client.top)
          expect.soft(geometry.outline.bottom).toBeLessThanOrEqual(geometry.client.bottom)
          expect(Math.abs(geometry.dateCenter - geometry.columnCenter)).toBeLessThanOrEqual(1)
          expect(Math.abs(geometry.sentenceLeft - geometry.titleLeft)).toBeLessThanOrEqual(1)
          expect(geometry.line.height).toBeGreaterThanOrEqual(48)
          expect(geometry.sentenceHeight).toBeLessThanOrEqual(geometry.lineHeight * 2 + 1)
        })
      }
    }
  })
}
}
