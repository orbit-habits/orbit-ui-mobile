import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockCalendarSyncEvent } from '@orbit/shared/__tests__/factories'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { calendarAutoSyncStateSchema, calendarEventsResponseSchema, userCalendarsSchema } from '@orbit/shared/types/calendar'
import { calendarMonthResponseSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'
import { readOutlineVisibility } from './focus-indicators'
import { measureNotificationFill } from './notification-fill-geometry'

const calendars = userCalendarsSchema.parse([
  { id: 'family', name: 'Família', accessRole: 'owner', primary: false, backgroundColor: null, isSynced: true },
])
const events = calendarEventsResponseSchema.parse([
  createMockCalendarSyncEvent({ id: 'plain', title: 'Caminhar', calendarName: '', description: null, startDate: '2026-10-16', startTime: null, endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] }),
  createMockCalendarSyncEvent({ id: 'selected', title: 'Ler', calendarName: '', description: null, startDate: '2026-10-16', startTime: null, endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] }),
  createMockCalendarSyncEvent({ id: 'blocked', title: 'Planejar', calendarName: '', description: null, endTime: null, isRecurring: true, recurrenceRule: 'RRULE:FREQ=DAILY;UNTIL=20260701T043000Z', startDate: '2026-01-01', startTime: '00:30', startUtc: '2026-01-01T05:30:00Z', recurrenceTimeZone: null, reminders: [] }),
])
for (const width of [320, 412, 1352]) {
  for (const colorScheme of ['dark', 'light'] as const) {
    test.describe(`Calendars event rows at ${width}px in ${colorScheme}`, () => {
      const profile = profileSchema.parse({ ...profileFixture, language: 'pt-BR', plan: 'pro', hasProAccess: true, hasGoogleConnection: true, themePreference: colorScheme })
      test.use({ viewport: { width, height: 640 }, colorScheme, appLocale: 'pt-BR', subscriptionState: 'trial', layoutProfile: profile, layoutCalendars: calendars })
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

      test('lists the events as pressable rows, keeps the import button above the bar and the select all beside Back', async ({ page }) => {
        await page.goto('/calendar?import=1')
        const plain = page.getByRole('button', { name: /^Caminhar/ })
        const importRow = page.getByRole('button', { name: ptBR.calendar.dayDetail.importEvents })
        await expect(plain.or(importRow).first()).toBeVisible()
        if (!(await plain.count())) await importRow.click()
        const selected = page.getByRole('button', { name: /^Ler/ })
        const blocked = page.getByRole('button', { name: /^Planejar/ })
        await expect(plain).toHaveAttribute('aria-pressed', 'true')
        await plain.click()
        await expect(plain).toHaveAttribute('aria-pressed', 'false')
        await expect(selected).toHaveAttribute('aria-pressed', 'true')
        await expect(blocked).toBeDisabled()
        await expect(blocked).toHaveAccessibleDescription(ptBR.calendar.importIssue.utcUntilOffsetShift)
        const doc = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
        expect(doc).toBe(true)
        const importButton = page.getByRole('button', { name: /^Importar/ })
        await expect(importButton).toBeVisible()
        const selectAll = page.getByRole('button', { name: new RegExp(`^(${ptBR.calendar.selectAll}|${ptBR.calendar.deselectAll})$`) })
        const back = page.locator('header.k-top').getByRole('button').first()
        const place = await page.evaluate(() => {
          const middle = (element: Element | null) => { const box = element?.getBoundingClientRect(); return box ? box.top + box.height / 2 : null }
          const bar = document.querySelector('.k-tab')?.closest('nav, footer, div')?.getBoundingClientRect()
          return { barTop: bar && bar.height > 0 ? bar.top : window.innerHeight, viewport: window.innerHeight, top: middle(document.querySelector('header.k-top button')) }
        })
        const [importBox, selectBox, backBox] = [await importButton.boundingBox(), await selectAll.boundingBox(), await back.boundingBox()]
        expect(importBox!.y + importBox!.height).toBeLessThanOrEqual(place.barTop + 0.5)
        expect(importBox!.y).toBeGreaterThanOrEqual(0)
        expect(Math.abs(selectBox!.y + selectBox!.height / 2 - (backBox!.y + backBox!.height / 2))).toBeLessThanOrEqual(2)
        for (const control of [selectBox!, backBox!, importBox!]) expect(control.height).toBeGreaterThanOrEqual(44 - 0.5)
        await page.mouse.wheel(0, 2000)
        await page.mouse.move(0, 0)
        const after = await importButton.boundingBox()
        expect(Math.abs(after!.y - importBox!.y)).toBeLessThanOrEqual(0.5)
      })
    })
  }
}
