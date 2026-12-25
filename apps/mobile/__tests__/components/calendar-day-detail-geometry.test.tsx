import React from 'react'
import { createTokensV2 } from '@/lib/theme'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CalendarDayDetail } from '@/app/(tabs)/calendar/_components/calendar-day-detail'
import { i18n } from '@/lib/i18n'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import type { CalendarSyncEvent } from '@orbit/shared'
import { calendarDayCardDate, makeCalendarDayCardEntries } from '@orbit/shared/test-support/calendar-day-card-fixtures'

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

vi.unmock('react-i18next')
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
const TestRenderer = require('react-test-renderer')
afterEach(async () => { await i18n.changeLanguage('en') })

const events: CalendarSyncEvent[] = Array.from({ length: 3 }, (_, index) => ({
  id: `event-${index}`, title: index === 0 ? '1:1 FutureProofing Engineering' : `Evento ${index}`,
  description: null, startDate: '2026-09-12', startTime: '09:00', endTime: null,
  isRecurring: false, recurrenceRule: null, reminders: [], calendarName: 'Trabalho',
}))

const tokens = createTokensV2('purple', 'light')

function day(options: { loggable: boolean; events?: CalendarSyncEvent[]; loading?: boolean; entries?: ReturnType<typeof makeCalendarDayCardEntries> }) {
  return <CalendarDayDetail tokens={tokens} selectedDate={calendarDayCardDate} title="Hoje"
    loadingLabel={options.loading ? i18n.t('calendar.loading') : undefined}
    filteredEntries={options.entries ?? makeCalendarDayCardEntries()} completedCount={2} calendarEvents={options.events ?? []} showEventSource calendarEventsState="ready"
    loggable={options.loggable} pendingEntryStates={new Map()}
    onEntryChange={() => null} onRetryCalendarEvents={vi.fn()} onReconnectCalendarEvents={vi.fn()} onOpenCalendarImport={vi.fn()} onViewPro={vi.fn()} onGoToDay={vi.fn()}
    displayTime={(time) => time} t={i18n.t} />
}

function render(element: React.ReactElement) {
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree
}

const widths = [320, 360, 412, 840]
const locales = ['en', 'pt-BR']

describe('the day of the calendar on the phone', () => {
  it.each(widths.flatMap((width) => locales.flatMap((locale) => [false, true].map((loggable) => ({ width, locale, loggable })))))('keeps every habit row at 56 or more and inside the page at $width in $locale with loggable=$loggable', async ({ width, locale, loggable }) => {
    await i18n.changeLanguage(locale)
    const entries = makeCalendarDayCardEntries()
    const tree = render(day({ loggable, entries }))
    try {
      for (const scale of [1, 2]) {
        const measured = measureProfileRow(tree.toJSON(), width - 52, scale)
        for (const entry of entries) {
          const row = measured.controls.find((control) => control.accessibilityLabel?.startsWith(entry.title))!
          expect(row, entry.title).toBeDefined()
          expect(row.height, JSON.stringify(row)).toBeGreaterThanOrEqual(56)
          expect(row.left).toBeGreaterThanOrEqual(0)
          expect(row.right).toBeLessThanOrEqual(width - 52)
          const title = measured.texts.find((text) => text.label === entry.title)!
          expect(title.lines).toBeLessThanOrEqual(2)
          if (title.clipped) expect(title.lines).toBe(2)
          expect(row.accessibilityLabel).toContain(entry.title)
        }
        for (const text of measured.texts) {
          expect(text.left, JSON.stringify(text)).toBeGreaterThanOrEqual(0)
          expect(text.right, JSON.stringify(text)).toBeLessThanOrEqual(width - 52)
        }
      }
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(widths.flatMap((width) => locales.map((locale) => ({ width, locale }))))('gives the round check and the way to the day a target of 44 or more at $width in $locale', async ({ width, locale }) => {
    await i18n.changeLanguage(locale)
    const tree = render(day({ loggable: true }))
    try {
      const measured = measureProfileRow(tree.toJSON(), width - 52, 1)
      const checks = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string } }) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox')
      expect(checks).toHaveLength(makeCalendarDayCardEntries().length)
      for (const check of checks) {
        const control = measured.controls.find((candidate) => candidate.accessibilityLabel === check.props.accessibilityLabel && candidate.width <= 56)!
        expect(Math.min(control.width, control.height), check.props.accessibilityLabel).toBeGreaterThanOrEqual(44)
      }
      const route = measured.controls.find((control) => control.accessibilityLabel === i18n.t('calendar.goToDay'))!
      expect(route.height).toBeGreaterThanOrEqual(44)
      const label = measured.texts.find((text) => text.label === i18n.t('calendar.goToDay'))!
      expect(label.lines).toBe(1)
      expect(label.clipped).toBe(false)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(widths.flatMap((width) => locales.map((locale) => ({ width, locale }))))('keeps the events of Google in one line each, with the long name cut at two lines, at $width in $locale', async ({ width, locale }) => {
    await i18n.changeLanguage(locale)
    const tree = render(day({ loggable: false, events, entries: [] }))
    try {
      const measured = measureProfileRow(tree.toJSON(), width - 52, 1)
      for (const event of events) {
        const row = measured.controls.find((control) => control.accessibilityLabel?.startsWith(event.title))!
        expect(row, event.title).toBeDefined()
        expect(row.height).toBeGreaterThanOrEqual(56)
        const title = measured.texts.find((text) => text.label === event.title)!
        expect(title.lines).toBeLessThanOrEqual(2)
        expect(measured.texts.find((text) => text.label === '09:00' && text.top >= row.top && text.bottom <= row.bottom)).toBeDefined()
      }
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(locales.map((locale) => ({ locale })))('shows the loading note in place of the rows, with no control that can be pressed, in $locale', async ({ locale }) => {
    await i18n.changeLanguage(locale)
    const tree = render(day({ loggable: true, loading: true }))
    try {
      expect(tree.root.findByProps({ testID: 'calendar-day-detail' }).props.accessibilityState).toMatchObject({ busy: true })
      const pressable = tree.root.findAll((node: { type: unknown; props: { disabled?: boolean } }) => node.type === 'Pressable' && !node.props.disabled)
      expect(pressable.filter((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel !== i18n.t('calendar.goToDay'))).toHaveLength(0)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })
})
