import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { buildCalendarGridColumns } from '@orbit/shared/hooks'
import { CalendarWeekView } from '@/app/(tabs)/calendar/_components/calendar-week-view'

it('shows the count for habits without a time and leaves days with no habits blank', async () => {
  const entries: CalendarDayEntry[] = ['Read', 'Walk', 'Cook', 'Write'].map((title, i) => ({
    habitId: title, title, status: i < 2 ? 'completed' : 'upcoming', isBadHabit: false, dueTime: null, isOneTime: false,
  }))
  const columns = buildCalendarGridColumns(new Date(2026, 8, 14), new Date(2026, 8, 20), '2026-09-17')
  let tree!: TestRenderer.ReactTestRenderer
  await act(() => {
    tree = TestRenderer.create(<CalendarWeekView columns={columns} dayMap={new Map([['2026-09-17', entries]])}
      events={[]} selectedDay={null} nowTime={null} showEventSource={false} slideDirection={null}
      onSelectDay={vi.fn()} onOpenEvent={vi.fn()} displayTime={value => value} language="en" />)
  })
  try {
    expect(tree.root.findAll(node => String(node.type) === 'Text' && node.props.children === '2/4').length).toBeGreaterThan(0)
    expect(tree.root.findAll(node => String(node.type) === 'Text' && node.props.children === '0/0')).toHaveLength(0)
  } finally {
    await act(() => tree.unmount())
  }
})
