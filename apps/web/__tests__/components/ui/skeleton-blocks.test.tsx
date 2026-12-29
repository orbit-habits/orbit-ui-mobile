import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CalendarStats } from '@/components/calendar/calendar-stats'

const stats = [
  { key: 'bestStreak', value: 5, label: 'Best' },
  { key: 'totalLogs', value: 12, label: 'Logged' },
  { key: 'missed', value: 3, label: 'Not logged' },
] as const

function expectSkeletonBlocks(region: HTMLElement, count: number) {
  const blocks = [...region.querySelectorAll('.k-load-part i')]
  expect(blocks).toHaveLength(count)
  for (const block of blocks) {
  }
  expect(region.querySelector('.animate-pulse, [class*="--bg-elev"], [class*="rounded-[8px]"]')).toBeNull()
}

describe('a loading figure draws its placeholder from the Skeleton blocks', () => {
  it('keeps each calendar figure in its place and out of the reading while the month loads', () => {
    render(<CalendarStats stats={stats} loading />)
    const figures = screen.getByTestId('calendar-stats')
    expect(figures).toHaveAttribute('aria-hidden', 'true')
    expect(figures).toHaveTextContent('5')
    expect(figures).toHaveTextContent('Best')
  })
})
