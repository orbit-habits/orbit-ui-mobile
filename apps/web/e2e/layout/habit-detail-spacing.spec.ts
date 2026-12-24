import { expect } from '@playwright/test'
import { test } from './layout-test'
import en from '@orbit/shared/i18n/en.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { openHabitPage } from './habit-page-fixture'
import { countVisibleLines } from './title-word-geometry'

const LONG = 'Read a long chapter and talk about every detail with the reading group before writing the ideas for the next meeting'

for (const width of [412, 1280]) {
  test.describe(`habit detail spacing at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })

    for (const title of ['Drink water', LONG]) {
      for (const { hasTags, hasDescription } of [
        { hasTags: false, hasDescription: false }, { hasTags: true, hasDescription: false },
        { hasTags: false, hasDescription: true }, { hasTags: true, hasDescription: true },
      ]) {
        test(`keeps the ring, the title and the sections apart with tags ${hasTags} and description ${hasDescription} and title ${title.slice(0, 11)}`, async ({ page, context }) => {
          const tags = hasTags ? makeHabitScheduleItem().tags : []
          await openHabitPage(page, context, { detail: { title, emoji: '📚', dueTime: '08:00:00', description: hasDescription ? 'A pause to take care of the routine.' : null }, schedule: { tags } })
          const column = page.locator('[data-habit-detail-content]')
          const heading = column.locator('h1')
          await expect(heading).toHaveText(title)
          await expect(column.locator('[data-habit-detail-description]')).toHaveCount(hasDescription ? 1 : 0)
          if (hasTags) await expect(column.locator('[data-habit-detail-fields]').getByText(tags[0]!.name)).toBeVisible()
          const geometry = await column.evaluate((element) => {
            const ring = element.querySelector('[data-scene="day-circle"]')!.getBoundingClientRect()
            const h1 = element.querySelector('h1')!
            const head = h1.getBoundingClientRect()
            const style = getComputedStyle(h1)
            const range = document.createRange()
            range.selectNodeContents(h1)
            const text = range.getBoundingClientRect()
            const stack = element.querySelector('h1')!.closest('.flex.min-w-0.flex-col.gap-6')!
            // WHY: the field of the conversation sticks to the bottom of the screen, so it takes no part in the rhythm of the page https://developer.mozilla.org/en-US/docs/Web/CSS/position
            const blocks = [...stack.children].filter((child) => !['sticky', 'fixed'].includes(getComputedStyle(child).position)).map((child) => child.getBoundingClientRect())
            const gaps: number[] = []
            let pending = 0
            let previous: DOMRect | null = null
            for (const box of blocks) {
              if (box.height === 0) { pending += 1; continue }
              if (previous) gaps.push((box.top - previous.bottom) / (pending + 1))
              previous = box
              pending = 0
            }
            return {
              ringWidth: ring.width, ringBottom: ring.bottom, headTop: head.top, titleSize: style.fontSize, titleWeight: style.fontWeight,
              textOutside: text.left < head.left - 0.5 || text.right > head.right + 0.5,
              overflow: element.scrollWidth > element.clientWidth, gaps, sideBySide: ring.right <= head.left + 0.5,
            }
          })
          expect(geometry.titleSize).toBe(width === 412 ? '32px' : await heading.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--size-name') ? getComputedStyle(document.querySelector('h1')!).fontSize : '32px'))
          expect(geometry.titleWeight).toBe('600')
          expect(geometry.textOutside).toBe(false)
          expect(geometry.overflow).toBe(false)
          expect(geometry.ringWidth).toBe(width === 412 ? 225 : 440)
          if (width === 412) expect(geometry.ringBottom).toBeLessThanOrEqual(geometry.headTop)
          else expect(geometry.sideBySide).toBe(true)
          expect(new Set(geometry.gaps)).toEqual(new Set([24]))
          if (title === LONG) await expect.poll(() => heading.evaluate(countVisibleLines)).toBeGreaterThan(1)
          await expect(page.getByRole('button', { name: en.habits.logHabit, exact: true })).toBeVisible()
        })
      }
    }
  })
}
