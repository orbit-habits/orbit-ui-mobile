import React from 'react'
import { describe, expect, it } from 'vitest'
import { CalendarStats, type CalendarStat } from '@/app/(tabs)/calendar/_components/calendar-stats'

const TestRenderer = require('react-test-renderer')

const stats = [
  { key: 'bestStreak', value: 5, label: 'Best streak' },
  { key: 'totalLogs', value: 42, label: 'Logs' },
  { key: 'missed', value: 3, label: 'Missed' },
] as const satisfies readonly [CalendarStat, CalendarStat, CalendarStat]

function textsOf(element: React.ReactElement): string[] {
  let tree!: import('react-test-renderer').ReactTestRenderer
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  const texts = tree.root.findAll((node) => (node.type as unknown) === 'Text').flatMap((node) => [node.props.children].flat()).map(String)
  TestRenderer.act(() => tree.unmount())
  return texts
}

describe('CalendarStats (mobile)', () => {
  it('shows the three figures with their names', () => {
    const texts = textsOf(<CalendarStats stats={stats} />)
    for (const word of ['5', '42', '3', 'Best streak', 'Logs', 'Missed']) expect(texts).toContain(word)
  })

  it('states no data instead of zero for an empty month', () => {
    const texts = textsOf(<CalendarStats stats={stats} state="empty" emptyLabel="no data" />)
    expect(texts.filter((text) => text === 'no data')).toHaveLength(3)
    expect(texts).not.toContain('42')
    for (const word of ['Best streak', 'Logs', 'Missed']) expect(texts).toContain(word)
  })
})
