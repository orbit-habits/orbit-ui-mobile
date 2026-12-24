import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CalendarStats } from '@/components/calendar/calendar-stats'

const stats = [
  { key: 'bestStreak', value: 5, label: 'Best streak' },
  { key: 'totalLogs', value: 12, label: 'Logs' },
  { key: 'missed', value: 3, label: 'Missed' },
] as const

describe('CalendarStats', () => {
  it('renders the three figures of the period with their names', () => {
    render(<CalendarStats stats={stats} />)
    for (const [value, label] of [['5', 'Best streak'], ['12', 'Logs'], ['3', 'Missed']] as const) {
      expect(screen.getByText(label)).toBeInTheDocument()
      expect(screen.getByText(value)).toBeInTheDocument()
    }
    expect(screen.getByTestId('calendar-stats')).not.toHaveAttribute('aria-hidden')
  })

  it('hides the figures from a screen reader while they load', () => {
    render(<CalendarStats stats={stats} state="loading" />)
    expect(screen.getByTestId('calendar-stats')).toHaveAttribute('aria-hidden', 'true')
  })

  it('states a word instead of zero for a period with no data', () => {
    render(<CalendarStats stats={[{ ...stats[0], value: 0 }, { ...stats[1], value: 0 }, { ...stats[2], value: 0 }]} state="empty" emptyLabel="No data" />)
    expect(screen.getAllByText('No data')).toHaveLength(3)
    expect(screen.queryByText('0')).toBeNull()
  })
})
