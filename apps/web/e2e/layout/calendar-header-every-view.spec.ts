import { expect, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { chooseCalendarView } from './calendar-view-choice'
import { test } from './upgrade-fixtures'

async function measureHeader(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready
    const box = (element: Element) => {
      const bounds = element.getBoundingClientRect()
      return { left: bounds.left, top: bounds.top, right: bounds.right, width: bounds.width, height: bounds.height }
    }
    const navigation = document.querySelector('[data-testid$="-navigation"]')!
    const [title, ...chevrons] = [...navigation.querySelectorAll('button')]
    const range = document.createRange()
    range.selectNodeContents(title!)
    const lines = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size
    const target = (button: Element) => {
      const bounds = button.getBoundingClientRect()
      const covers = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.85]].map(([x, y]) => document.elementFromPoint(bounds.left + bounds.width * x!, bounds.top + bounds.height * y!)).filter((hit) => !button.contains(hit)).map((hit) => `${hit?.tagName}.${hit?.getAttribute('class')}`)
      return { width: bounds.width, height: bounds.height, hit: covers.length === 0, covers }
    }
    return {
      top: box(document.querySelector('header.k-top')!), selector: box(document.querySelector('header.k-top [data-segmented-control]')!), turn: box(navigation),
      title: { text: title!.textContent, lines, target: target(title!), whole: range.getBoundingClientRect().right <= navigation.getBoundingClientRect().right + 0.5 },
      chevrons: chevrons.map(target), count: navigation.querySelectorAll('button').length, page: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
    }
  })
}

for (const width of [320, 412, 600, 840, 1352]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    test.describe(`${locale} calendar header at ${width}px`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { timeZone: 'UTC', weekStartDay: 1 } })
      test('keeps the top line and the name of the period in one place in every view and month', async ({ page, context }) => {
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth, (route) => route.fulfill({ json: calendarDotsMonth }))
        await page.goto('/calendar')
        await expect(page.getByTestId('calendar-grid')).toBeVisible()
        await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
        const first = await measureHeader(page)
        const same = async (label: string) => {
          await expect.poll(async () => {
            const now = await measureHeader(page)
            return [now.top.top - first.top.top, now.top.height - first.top.height, now.selector.top - first.selector.top, now.selector.left - first.selector.left, now.selector.width - first.selector.width,
              now.turn.top - first.turn.top, now.turn.left - first.turn.left, now.turn.height - first.turn.height].map((delta) => Math.abs(delta) <= 0.5)
          }, label).toEqual(Array.from({ length: 8 }, () => true))
        }
        for (const view of ['month', 'week', 'range', 'agenda', 'month'] as const) {
          await chooseCalendarView(page, words, view)
          await expect(page.locator(`[data-calendar-view="${view}"]`)).toBeVisible()
          await same(`${view} header`)
          const header = await measureHeader(page)
          expect(header.count, view).toBe(3)
          expect(header.title.lines, `${view} title`).toBe(1)
          expect(header.title.whole, `${view} title ${JSON.stringify(header)}`).toBe(true)
          expect(header.title.target.height, view).toBeGreaterThanOrEqual(44)
          expect(header.title.target.hit, `${view} title ${JSON.stringify(header)}`).toBe(true)
          for (const chevron of header.chevrons) { expect(chevron.width, view).toBeGreaterThanOrEqual(44); expect(chevron.height, view).toBeGreaterThanOrEqual(44); expect(chevron.hit, `${view} ${JSON.stringify(header)}`).toBe(true) }
          expect(header.scroll, view).toBe(header.page)
        }
        const navigation = page.locator('[data-testid$="-navigation"]')
        const title = navigation.getByRole('button').nth(0)
        const text = await title.textContent()
        for (const step of [[1, 'previous'], [2, 'next'], [2, 'next'], [1, 'previous']] as const) {
          const before = await title.textContent()
          await navigation.getByRole('button').nth(step[0]).click()
          await expect.poll(() => title.textContent(), step[1]).not.toBe(before)
          await same(`month after ${step[1]}`)
        }
        expect(await title.textContent()).toBe(text)
        for (const view of ['week', 'range', 'agenda'] as const) {
          await chooseCalendarView(page, words, view)
          const label = await title.textContent()
          await navigation.getByRole('button').nth(1).click()
          await expect.poll(() => title.textContent(), `${view} previous`).not.toBe(label)
          await same(`${view} after previous`)
          await title.click()
          await expect.poll(() => title.textContent(), `${view} back to now`).toBe(label)
          await expect(title).toHaveAccessibleName(words.calendar.period.goToCurrent.replace('{period}', label!))
        }
      })
    })
  }
}
