import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockCalendarSyncEvent } from '@orbit/shared/__tests__/factories'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { calendarAutoSyncStateSchema, calendarEventsResponseSchema, userCalendarsSchema } from '@orbit/shared/types/calendar'
import { calendarMonthResponseSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { formatCatalogMessage } from '../support/messages'
import { setLayoutProfileSession } from './profile-session'
import { countVisibleLines } from './title-word-geometry'
import { test } from './upgrade-fixtures'

const habitTitle = 'Caminhar pelo bairro depois do trabalho e conversar com os amigos sobre os planos para a semana e os caminhos que queremos conhecer juntos'
const selectedDate = '2026-09-04'
const month = calendarMonthResponseSchema.parse({
  habits: [habitTitle, 'Ler'].map((title, index) => makeHabitScheduleItem({
    id: `habit-${index}`, title, children: [], hasSubHabits: false,
    dueDate: selectedDate, dueTime: '08:00', scheduledDates: [selectedDate],
  })),
  logs: {},
})
const calendars = userCalendarsSchema.parse([
  { id: 'work', name: 'Trabalho', accessRole: 'owner', primary: true, backgroundColor: null, isSynced: true },
])
const events = calendarEventsResponseSchema.parse(Array.from({ length: 4 }, (_, index) => createMockCalendarSyncEvent({
  id: `event-${index}`, title: `Encontro ${index}`, startDate: selectedDate, startTime: '09:00', calendarName: 'Trabalho',
})))
const profile = profileSchema.parse({ ...profileFixture, language: 'pt-BR', hasProAccess: true, hasGoogleConnection: true, themePreference: 'dark', uses24HourClock: true })

for (const width of [320, 412, 1280]) {
  test.describe(`Calendar day card at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 }, appLocale: 'pt-BR', colorScheme: 'dark', subscriptionState: 'trial', layoutProfile: profile, layoutCalendars: calendars, guidedFlows: true })
    test.beforeEach(async ({ context }) => {
      await setLayoutProfileSession(context, profile, calendars)
      const responses: ReadonlyArray<readonly [string, unknown]> = [
        [API.profile.get, profile], [API.habits.calendarMonth, month],
        [API.calendar.events, events],
        [API.calendar.autoSyncState, calendarAutoSyncStateSchema.parse({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true })],
      ]
      for (const [path, response] of responses) {
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path, (route) => route.fulfill({ json: response }))
      }
    })

    test('uses the drawn content edge, group rhythm and label target', async ({ page }) => {
      await page.goto('/calendar')
      const label = page.getByRole('button', { name: habitTitle, exact: true })
      await expect(label).toBeVisible()
      const card = label.locator('xpath=ancestor::section[1]')
      await expect(card.getByRole('button', { name: formatCatalogMessage('pt-BR', 'calendar.dayDetail.viewAllEvents', { count: events.length }), exact: true })).toBeVisible()
      await page.evaluate(async () => { await document.fonts.ready })
      const headlineText = label.locator('xpath=ancestor::*[@data-personal-text-action][1]').locator('[data-personal-text-content] [data-personal-text]')
      await expect(async () => {
        const geometry = await card.evaluate((element, habitTitle) => {
          const bounds = element.getBoundingClientRect()
          const directGroups = [...element.firstElementChild!.children] as HTMLElement[]
          const groupContaining = (target: Element) => directGroups.find((group) => group.contains(target))!
          const title = element.querySelector('h2')!
          const summary = title.nextElementSibling!
          const summaryStyle = getComputedStyle(summary)
          const label = [...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.getAttribute('aria-label') === habitTitle && button.getAttribute('role') !== 'checkbox')!
          const rowBody = label.closest('[data-slot="list-row-body"]')!
          const habitGroup = groupContaining(rowBody)
          const switchGroup = groupContaining(element.querySelector('[role="switch"]')!)
          const goToDayGroup = groupContaining(element.querySelector('a[href^="/?date="]')!)
          const eventSelector = 'button[data-all-day], button[aria-label^="09:00,"]'
          const eventGroup = groupContaining(element.querySelector(eventSelector)!)
          const groups = [groupContaining(title), switchGroup, habitGroup, goToDayGroup, eventGroup]
          const rows = [...habitGroup.children] as HTMLElement[]
          const eventRows = [...eventGroup.querySelectorAll<HTMLElement>(eventSelector)]
          const rowBodyBox = rowBody.getBoundingClientRect()
          const labelBox = label.getBoundingClientRect()
          const labelStyle = getComputedStyle(rowBody)
          const titleContent = label.closest('[data-personal-text-action]')!.querySelector<HTMLElement>('[data-personal-text-content]')!
          const titleTargetStyle = getComputedStyle(titleContent)
          const headline = titleContent.querySelector<HTMLElement>('[data-personal-text]')!
          const muted = document.createElement('span')
          muted.style.color = 'var(--fg-3)'
          element.append(muted)
          const mutedColor = getComputedStyle(muted).color
          muted.remove()
          const fills = [...rows, ...element.querySelectorAll<HTMLElement>('a, button:not([role="checkbox"])')].filter((target) => rows.includes(target) || !habitGroup.contains(target))
          return {
            titleInsets: [title.getBoundingClientRect().left - bounds.left, title.getBoundingClientRect().top - bounds.top],
            summaryGap: summary.getBoundingClientRect().top - title.getBoundingClientRect().bottom,
            summaryFont: summaryStyle.fontFamily, summarySize: Number.parseFloat(summaryStyle.fontSize), summaryColor: summaryStyle.color,
            mutedColor,
            groupGaps: groups.slice(1).map((group, index) => group.getBoundingClientRect().top - groups[index]!.getBoundingClientRect().bottom),
            bottomInset: bounds.bottom - groups.at(-1)!.getBoundingClientRect().bottom,
            fillInsets: fills.map((fill) => { const box = fill.getBoundingClientRect(); return [box.left - bounds.left, bounds.right - box.right] }),
            dayGap: rows[1]!.getBoundingClientRect().top - rows[0]!.getBoundingClientRect().bottom,
            eventGaps: eventRows.slice(1).map((row, index) => row.getBoundingClientRect().top - eventRows[index]!.getBoundingClientRect().bottom),
            labelHeight: label.getBoundingClientRect().height, labelMinimum: Number.parseFloat(labelStyle.minHeight),
            labelPadding: [labelStyle.paddingTop, labelStyle.paddingBottom, labelStyle.paddingLeft, labelStyle.paddingRight],
            titleTargetPadding: [titleTargetStyle.paddingTop, titleTargetStyle.paddingBottom],
            titleTargetEdges: [labelBox.top - rowBodyBox.top, rowBodyBox.bottom - labelBox.bottom],
            headlineTopInset: headline.getBoundingClientRect().top - rowBodyBox.top,
          }
        }, habitTitle)
        const headlineLines = await headlineText.evaluate(countVisibleLines)
        expect(geometry.titleInsets).toEqual([24, 24])
        expect(geometry.summaryGap).toBeCloseTo(4)
        expect(geometry.summaryFont).toMatch(/Geist.?Mono/i)
        expect(geometry.summarySize).toBe(12)
        expect(geometry.summaryColor).toBe(geometry.mutedColor)
        expect(geometry.bottomInset).toBeCloseTo(24)
        expect(geometry.groupGaps).toEqual([16, 16, 16, 16])
        for (const insets of geometry.fillInsets) expect(insets).toEqual([24, 24])
        expect(geometry.dayGap).toBeCloseTo(0)
        expect(geometry.eventGaps).toEqual([4, 4])
        expect(geometry.labelHeight).toBeGreaterThanOrEqual(68)
        expect(geometry.labelMinimum).toBeGreaterThanOrEqual(68)
        expect(geometry.labelPadding).toEqual(['0px', '0px', '16px', '16px'])
        expect(geometry.titleTargetPadding).toEqual(['12px', '12px'])
        for (const edge of geometry.titleTargetEdges) expect(edge).toBeCloseTo(0)
        expect(geometry.headlineTopInset).toBeCloseTo(12)
        expect(headlineLines).toBe(2)
      }).toPass({ timeout: 15_000 })
    })
  })
}

for (const width of [412, 1352]) {
  for (const { locale, messages } of [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const) {
    const freeProfile = profileSchema.parse({ ...profileFixture, language: locale, hasProAccess: false, hasGoogleConnection: false, themePreference: 'dark' })
    test.describe(`Free calendar day card at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: locale, colorScheme: 'dark', subscriptionState: 'free', layoutProfile: freeProfile, guidedFlows: true })
      test.beforeEach(async ({ context }) => {
        const responses: ReadonlyArray<readonly [string, unknown]> = [[API.profile.get, freeProfile], [API.habits.calendarMonth, month]]
        for (const [path, response] of responses) {
          await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path, (route) => route.fulfill({ json: response }))
        }
      })

      test('places the notice after Open in Today with one Pro action', async ({ page }) => {
        await page.goto('/calendar')
        const notice = page.locator('[data-capacity-notice]')
        await expect(notice).toBeVisible()
        await expect(notice.getByText(messages.calendar.proBoundary.title, { exact: true })).toBeVisible()
        await expect(notice.getByText(messages.calendar.proBoundary.body, { exact: true })).toBeVisible()
        const card = notice.locator('xpath=ancestor::section[1]')
        await expect(card.getByRole('button', { name: habitTitle, exact: true })).toBeVisible()
        await expect(card.getByText(messages.common.proBadge, { exact: true })).toHaveCount(0)
        await expect(notice.getByRole('button')).toHaveCount(1)
        const action = notice.getByRole('button', { name: messages.calendar.proBoundary.action, exact: true })
        await expect(action).toHaveAttribute('data-size', 'sm')
        await expect(action).toHaveAttribute('data-variant', width === 412 ? 'primary' : 'secondary')
        await page.evaluate(async () => { await document.fonts.ready })
        const geometry = await notice.evaluate((element) => {
          const box = element.getBoundingClientRect()
          const card = element.closest('section')!
          const cardBox = card.getBoundingClientRect()
          const prior = element.previousElementSibling!
          const priorBox = prior.getBoundingClientRect()
          const style = getComputedStyle(element)
          const button = element.querySelector('button')!
          const buttonBox = button.getBoundingClientRect()
          const label = button.querySelector('span')!
          const labelRange = document.createRange()
          labelRange.selectNodeContents(label)
          return {
            insets: [box.left - cardBox.left, cardBox.right - box.right, cardBox.bottom - box.bottom],
            gap: box.top - priorBox.bottom,
            priorHref: prior.querySelector('a')?.getAttribute('href'),
            padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft],
            internalGap: style.gap,
            buttonInset: buttonBox.left - box.left,
            buttonWidth: buttonBox.width, noticeWidth: box.width,
            buttonLines: new Set([...labelRange.getClientRects()].map((rect) => Math.round(rect.top))).size,
            clipped: [...element.querySelectorAll<HTMLElement>('p, button span')].some((text) => text.scrollHeight > text.clientHeight || text.scrollWidth > text.clientWidth),
            pageWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
          }
        })
        expect(geometry.insets).toEqual([24, 24, 24])
        expect(geometry.gap).toBeCloseTo(16)
        expect(geometry.priorHref).toBe(`/?date=${selectedDate}`)
        expect(geometry.padding).toEqual(['16px', '16px', '16px', '16px'])
        expect(geometry.internalGap).toBe('12px')
        expect(geometry.buttonInset).toBeCloseTo(16)
        expect(geometry.buttonWidth).toBeLessThan(geometry.noticeWidth - 32)
        expect(geometry.buttonLines).toBe(1)
        expect(geometry.clipped).toBe(false)
        expect(geometry.scrollWidth).toBe(geometry.pageWidth)
        await action.click()
        await expect(page).toHaveURL(/\/upgrade$/)
      })
    })
  }
}
