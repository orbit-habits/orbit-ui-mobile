import type { ReactElement } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { ListRow } from '@/components/ui/list-row'
import { Sheet } from '@/components/ui/sheet'
import { CalendarAgendaView } from '@/components/calendar/calendar-agenda-view'
import { MOTION_SAFE } from '@/__tests__/support/compiled-class-rules'
import { compilePressDimRules, compilePressScaleRules, scaledWhilePressed, type PressScaleRule } from '@/__tests__/support/press-scale-rules'

const agendaEntry: CalendarDayEntry = { habitId: 'agenda-0', title: 'Read 10 minutes', status: 'upcoming', isBadHabit: false, dueTime: '08:00', isOneTime: false }

const pressableRows: [string, () => ReactElement][] = [
  ['a button row', () => <ListRow title="Morning run" onClick={vi.fn()} />],
  ['a link row', () => <ListRow title="Account" href="/profile/account" />],
  ['a switch row', () => <ListRow title="Reminders" toggle={{ checked: false, onChange: vi.fn() }} />],
  ['a row with a trailing action', () => <ListRow title="Morning run" onClick={vi.fn()} action={{ icon: 'trash', label: 'Remove row', onPress: vi.fn() }} />],
  ['a column row', () => <ListRow title="Automatic import" placement="column" onClick={vi.fn()} />],
  ['a personal row with a split visual copy', () => <ListRow title="Ana Silva" description="ana@example.com" textMode="personal" personalExpanded={false} onClick={vi.fn()} />],
  ['a calendar Agenda row', () => <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    <CalendarAgendaView startDate={new Date(2026, 9, 5)} dayMap={new Map([['2026-10-05', [agendaEntry]]])} events={[]} displayTime={(time) => time}
      todayKey="2026-10-05" nowTime={null} showEventSource={false} onImportEvent={vi.fn()} />
  </NextIntlClientProvider>],
]

const stillRows: [string, () => ReactElement][] = [
  ['a disabled row', () => <ListRow title="Morning run" onClick={vi.fn()} disabled />],
  ['a switch row while its change is pending', () => <ListRow title="Reminders" toggle={{ checked: false, pending: true, onChange: vi.fn() }} />],
]

describe('list row press feedback', () => {
  let dims: PressScaleRule[]
  let scales: PressScaleRule[]
  beforeAll(async () => { dims = await compilePressDimRules(); scales = await compilePressScaleRules() })
  afterEach(cleanup)

  it.each(pressableRows)('dims %s on press at once and never scales or moves it', (_name, row) => {
    render(row())
    const controls = document.querySelectorAll('[data-slot="list-row-body"], [data-testid="calendar-agenda-view"] button.k-hour')
    expect(controls).toHaveLength(1)
    expect(scaledWhilePressed(dims, controls[0]!).map(({ element }) => element), 'the pressed row dims as one control').toEqual([controls[0]])
    expect(scaledWhilePressed(dims, controls[0]!).map(({ media }) => media), 'the dim has no motion to remove').toEqual([[]])
    expect(scaledWhilePressed(scales, controls[0]!), 'the row never scales').toEqual([])
  })

  it.each(stillRows)('holds %s still on press', (_name, row) => {
    render(row())
    const control = document.querySelector('[data-slot="list-row-body"]')!
    expect(scaledWhilePressed(dims, control)).toEqual([])
    expect(scaledWhilePressed(scales, control)).toEqual([])
  })
})

describe('sheet close press scale', () => {
  let rules: PressScaleRule[]
  beforeAll(async () => { rules = await compilePressScaleRules() })
  afterEach(cleanup)

  it('scales the close glyph on press and never the close control that owns its fill and its 48px target', () => {
    render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><Sheet title="Options" onClose={vi.fn()}><p>Body</p></Sheet></NextIntlClientProvider>)
    const closes = document.querySelectorAll('.orbit-sheet-close')
    expect(closes).toHaveLength(1)
    const scaled = scaledWhilePressed(rules, closes[0]!)
    expect(scaled.map(({ element }) => element), 'the pressed close scales only its glyph').toEqual([closes[0]!.querySelector(':scope > svg')])
    expect(scaled.map(({ media }) => media), 'reduced motion removes the press scale').toEqual([[MOTION_SAFE]])
  })
})
