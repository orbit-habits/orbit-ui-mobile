import { __setWindowDimensions } from '@/test-mocks/react-native'
import React from 'react'
import { act } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { i18n } from '@/lib/i18n'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { CalendarAgendaView } from '@/app/(tabs)/calendar/_components/calendar-agenda-view'
import { CalendarEntryDetails } from '@/app/(tabs)/calendar/_components/calendar-entry-details'
import { buildCalendarDayMap, createTimeDisplay, parseAPIDate } from '@orbit/shared/utils'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'

vi.unmock('react-i18next')
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

const titles = ['Ler 10 minutos', 'Beber água', 'Evitar distrações', 'Preparar tudo para uma caminhada tranquila com cada coisa no seu lugar']
const dayMap = buildCalendarDayMap({
  habits: titles.map((title, index) => createMockHabitScheduleItem({
    id: `agenda-${index}`, title, dueDate: '2026-10-05', scheduledDates: ['2026-10-05'],
    children: [], hasSubHabits: false, dueTime: index === 0 ? '21:00' : index === 1 ? '08:00' : null, isBadHabit: index === 2,
  })),
  logs: { 'agenda-2': [{ id: 'avoid-log', date: '2026-10-05', value: 1, createdAtUtc: '2026-10-05T10:00:00Z' }] },
}, { from: '2026-10-05', to: '2026-10-11' }, new Date('2026-10-05T15:00:00Z'))

interface NativeNode {
  type: unknown
  props: Record<string, any>
  findAll: (predicate: (node: NativeNode) => boolean) => NativeNode[]
  findAllByType: (type: unknown) => NativeNode[]
  findByType: (type: unknown) => NativeNode
}
interface AgendaTree {
  root: NativeNode
  toJSON: () => Parameters<typeof measureProfileRow>[0]
  unmount: () => void
}
const TestRenderer = require('react-test-renderer') as { create: (element: React.ReactElement) => AgendaTree }
const quiet = { events: [], nowTime: null, showEventSource: false, onImportEvent: () => undefined }
let tree: AgendaTree | undefined
afterEach(async () => { if (tree) await act(() => tree!.unmount()); tree = undefined; await i18n.changeLanguage('en') })

for (const locale of ['pt-BR', 'en'] as const) {
  it.each([
    { outcome: 'completed', logged: true, bad: false, upcoming: false, dueTime: '08:00', en: 'done', pt: 'feito' },
    { outcome: 'missed', logged: false, bad: false, upcoming: false, dueTime: '08:00', en: 'not logged', pt: 'sem registro' },
    { outcome: 'upcoming', logged: false, bad: false, upcoming: true, dueTime: '08:00', en: 'scheduled', pt: 'agendado' },
    { outcome: 'indulged', logged: true, bad: true, upcoming: false, dueTime: '08:00', en: 'indulged', pt: 'cedeu' },
    { outcome: 'resisted', logged: false, bad: true, upcoming: false, dueTime: '08:00', en: 'resisted', pt: 'resistiu' },
    { outcome: 'untimed', logged: false, bad: false, upcoming: true, dueTime: null, en: 'scheduled', pt: 'agendado' },
  ])(`announces the full title, visible value and $outcome outcome in ${locale}`, async (scenario) => {
    await i18n.changeLanguage(locale)
    const day = '2026-10-05'
    const title = 'A full habit title with every preparation step and the complete destination '.repeat(8).trim()
    const entries = buildCalendarDayMap({
      habits: [createMockHabitScheduleItem({ id: scenario.outcome, title, scheduledDates: [day], dueTime: scenario.dueTime, isBadHabit: scenario.bad })],
      logs: scenario.logged ? { [scenario.outcome]: [{ id: 'log', date: day, value: 1, createdAtUtc: '2026-10-05T12:00:00Z' }] } : {},
    }, { from: day, to: day }, new Date(2026, 9, scenario.upcoming ? 5 : 6, 12))
    await act(() => { tree = TestRenderer.create(<CalendarAgendaView startDate={parseAPIDate(day)} dayMap={entries}
      displayTime={createTimeDisplay(locale, locale === 'pt-BR').displayTime} todayKey={day} {...quiet} />) })
    const value = scenario.dueTime ? locale === 'en' ? '8:00 AM' : '08:00' : i18n.t('calendar.timeGrid.noSetTime')
    const controls = tree!.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button')
    expect(controls).toHaveLength(1)
    expect(controls[0]!.props.accessibilityLabel).toBe(`${title}, ${value}, ${locale === 'en' ? scenario.en : scenario.pt}`)
    expect(tree!.root.findAll((node) => node.type === 'Text' && node.props.children === value).length).toBeGreaterThan(0)
    expect(tree!.root.findAllByType(CalendarEntryDetails)).toHaveLength(0)
  })

  it.each([412, 600, 840])(`lays out the Agenda rows with real ${locale} messages at %i`, async (width) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    await i18n.changeLanguage(locale)
    await act(() => { tree = TestRenderer.create(<CalendarAgendaView startDate={parseAPIDate('2026-10-05')} dayMap={dayMap}
      displayTime={createTimeDisplay(locale, true).displayTime} todayKey="2026-10-05" {...quiet} />) })
    const measured = measureProfileRow(tree!.toJSON(), width - 52, 1)
    expect(measured.boxes.filter((box) => box.testID === 'calendar-agenda-day')).toHaveLength(7)
    const headings = measured.texts.filter((text) => text.label.includes('outubro') || text.label.includes('October'))
    expect(headings[0]!.label).toBe(locale === 'pt-BR' ? 'Hoje, segunda-feira, 5 de outubro' : 'Today, Monday, October 5')
    expect(headings[1]!.label).toBe(locale === 'pt-BR' ? 'Terça-feira, 6 de outubro' : 'Tuesday, October 6')
    const names = measured.texts.filter((text) => titles.includes(text.label))
    const values = measured.texts.filter((text) => [i18n.t('calendar.timeGrid.noSetTime'), '08:00', '21:00'].includes(text.label))
    expect(names.map((name) => name.label)).toEqual([titles[1], titles[0], titles[2], titles[3]])
    expect(values.map((value) => value.label)).toEqual(['08:00', '21:00', i18n.t('calendar.timeGrid.noSetTime'), i18n.t('calendar.timeGrid.noSetTime')])
    const rows = measured.controls.filter((control) => titles.some((title) => control.labels.includes(title)))
    expect(rows).toHaveLength(4)
    for (const row of rows) expect(row.height).toBeGreaterThanOrEqual(56)
    for (const text of [...names, ...values]) expect(text.clipped).toBe(false)
    const control = tree!.root.findAll((node) => node.type === 'Pressable' && String(node.props.accessibilityLabel).startsWith(titles[0]!))[0]!
    await act(() => control.props.onPress())
    expect(tree!.root.findByType(CalendarEntryDetails).props.entries[0]!.title).toBe(titles[0])
  })
}

it('shows the line of now before the first row that starts after it, and a second row for a Google event', async () => {
  await i18n.changeLanguage('en')
  await act(() => { tree = TestRenderer.create(<CalendarAgendaView startDate={parseAPIDate('2026-10-05')} dayMap={dayMap}
    displayTime={(time) => time} todayKey="2026-10-05" events={[]} nowTime="12:00" showEventSource={false} onImportEvent={() => undefined} />) })
  const texts = tree!.root.findAll((node) => node.type === 'Text').map((node) => node.props.children)
  expect(texts).toContain('12:00')
})
