import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockCalendarSyncEvent } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { calendarAutoSyncStateSchema, calendarEventsResponseSchema, userCalendarsSchema } from '@orbit/shared/types/calendar'
import { calendarMonthResponseSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectLabelsFit, markRequiredLabels, markUserText } from './label-fit-contract'
import { expectPressDim } from './press-dim'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const calendarName = 'Calendário compartilhado dos compromissos e encontros de toda a minha família'
const calendars = userCalendarsSchema.parse([
  { id: 'family', name: calendarName, accessRole: 'owner', primary: false, backgroundColor: null, isSynced: true },
])
const events = calendarEventsResponseSchema.parse([
  createMockCalendarSyncEvent({ id: 'walk', title: 'Caminhar', calendarName: '', startDate: '2026-10-16', startTime: null, endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] }),
  createMockCalendarSyncEvent({ id: 'read', title: 'Ler', calendarName: '', startDate: null, startTime: null, endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] }),
])

async function expectAtBodyEdge(heading: Locator, body: Locator) {
  const contentLeft = await body.evaluate((element) => element.getBoundingClientRect().left)
  const bounds = await heading.boundingBox()
  expect(bounds).not.toBeNull()
  expect(Math.abs(bounds!.x - contentLeft)).toBeLessThanOrEqual(1)
}

async function doubleSheetText(sheet: Locator) {
  await sheet.evaluate((surface) => {
    const measurements = [...surface.querySelectorAll<HTMLElement>('*')]
      .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
      .map((element) => ({ element, size: Number.parseFloat(getComputedStyle(element).fontSize), line: Number.parseFloat(getComputedStyle(element).lineHeight) }))
    for (const { element, size, line } of measurements) {
      element.style.fontSize = `${size * 2}px`
      if (Number.isFinite(line)) element.style.lineHeight = `${line * 2}px`
    }
  })
}

async function expectWholeText(label: Locator) {
  await label.scrollIntoViewIfNeeded()
  await expect(label).toBeVisible()
  expect(await label.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const fragments = [...range.getClientRects()].filter((rect) => rect.width > 0)
    const bounds = element.getBoundingClientRect()
    if (!fragments.length || fragments.some((rect) => rect.left < bounds.left - 1 || rect.right > bounds.right + 1)) return false
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor)
      const clip = ancestor.getBoundingClientRect()
      if (fragments.some((rect) => (['hidden', 'clip'].includes(style.overflowX) && (rect.left < clip.left - 1 || rect.right > clip.right + 1))
        || (['hidden', 'clip'].includes(style.overflowY) && (rect.top < clip.top - 1 || rect.bottom > clip.bottom + 1)))) return false
    }
    return true
  }), 'enlarged text stays whole, allowing multiline layout').toBe(true)
}

for (const width of [320, 412]) {
  for (const locale of ['pt-BR', 'en'] as const) {
    test.describe(`Calendars sheet at ${width}px in ${locale}`, () => {
      const words = locale === 'pt-BR' ? ptBR : en
      const profile = profileSchema.parse({ ...profileFixture, language: locale, plan: 'pro', hasProAccess: true, hasGoogleConnection: true })
      test.use({ viewport: { width, height: 915 }, appLocale: locale, subscriptionState: 'trial', layoutProfile: profile, layoutCalendars: calendars })
      test.beforeEach(async ({ context }) => {
        await setLayoutProfileSession(context, profile, calendars)
        const responses: ReadonlyArray<readonly [string, unknown]> = [
          [API.calendar.events, events],
          [API.calendar.autoSyncState, calendarAutoSyncStateSchema.parse({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true })],
          [API.habits.calendarMonth, calendarMonthResponseSchema.parse({ habits: [], logs: {} })],
        ]
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        for (const [path, response] of responses) {
          await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path, (route) => route.fulfill({ json: response }))
        }
      })

      test('keeps the title, the calendar names and the dates whole on the page of the events', async ({ page }) => {
        await page.goto('/calendar?import=1')
        const title = page.getByRole('heading', { level: 1 })
        await expect(title).toBeVisible()
        const date = page.getByText(locale === 'pt-BR' ? 'sex., 16 de out.' : 'Fri, Oct 16', { exact: true })
        await expect(date).toBeVisible()
        await expect(page.getByText('2026-10-16', { exact: true })).toHaveCount(0)
        const firstRow = page.locator('[data-calendar-event-row]').first()
        await expectAtBodyEdge(title, firstRow.locator('.k-open'))
        await title.evaluate((element) => element.setAttribute('data-layout-wraps', ''))
        await markRequiredLabels(title)
        await markRequiredLabels(date)
        await markUserText(page, ['Caminhar', 'Ler'])
        await expectLabelsFit(page, page.locator('#orbit-main'), ['Caminhar', 'Ler'])
        if (width === 320 && locale === 'pt-BR') {
          await doubleSheetText(page.locator('#orbit-main'))
          for (const label of [title, date]) await expectWholeText(label)
        }
      })

      test('keeps the long calendar name whole in its switch row and the title on the edge of the rows', async ({ page }) => {
        await page.goto('/calendar')
        await page.getByRole('button', { name: words.calendar.options, exact: true }).click()
        const options = page.getByRole('dialog', { name: words.common.options, exact: true })
          .or(page.getByRole('menu', { name: words.calendar.options, exact: true }))
        await options.getByRole('button', { name: words.calendar.calendars.title, exact: true })
          .or(options.getByRole('menuitem', { name: words.calendar.calendars.title, exact: true })).click()
        const title = page.getByRole('heading', { level: 1 })
        await expect(title).toBeVisible()
        const row = page.getByRole('switch', { name: calendarName, exact: true })
        await expect(row).toBeVisible()
        await expect(row).toBeChecked()
        await expectAtBodyEdge(title, row.locator('[data-slot="list-row-title"]'))
        await title.evaluate((element) => element.setAttribute('data-layout-wraps', ''))
        await markRequiredLabels(title)
        await markUserText(page, [calendarName])
        await expectLabelsFit(page, page.locator('#orbit-main'), [calendarName])
        await expectPressDim(row)
        if (width === 320 && locale === 'pt-BR') {
          await doubleSheetText(page.locator('#orbit-main'))
          await expectWholeText(title)
        }
      })
    })
  }
}
