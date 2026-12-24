import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { DayCellWords } from '@orbit/shared/contracts/dates'
import {
  closeChrome,
  registerChromeLaunchHook,
  type Browser,
  type BrowserLaunch,
} from '@/__tests__/support/chromium'
import { DayCell } from '@/components/dates/day-cell'
import { DayStrip } from '@/components/dates/day-strip'
import { EventRow } from '@/components/dates/event-row'
import { MonthGrid } from '@/components/dates/month-grid'

const cellWords: DayCellWords = {
  none: 'none',
  partial: 'partial',
  full: 'full',
  notScheduled: 'not scheduled',
  of: 'of',
  today: 'today',
  readOnly: 'read only',
}

describe('DayStrip', () => {
  it('renders habit entries in order with the caller vocabulary and strip label', () => {
    const { container } = render(
      <DayStrip
        scope="habit"
        days={['done', 'missed', 'not-scheduled']}
        labels={['Mon 1', 'Tue 2', 'Wed 3']}
        words={{ done: 'complete', missed: 'missed', notScheduled: 'rest' }}
        label="Habit history"
      />,
    )

    expect(screen.getByRole('group', { name: 'Habit history' })).toBeInTheDocument()
    expect([...container.querySelectorAll('[data-state]')].map((node) => node.getAttribute('data-state'))).toEqual([
      'done',
      'missed',
      'not-scheduled',
    ])
    expect(screen.getByRole('img', { name: 'Mon 1, complete' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Wed 3, rest' })).toBeInTheDocument()
    expect(container.querySelector('[data-state="missed"]')).toHaveStyle({
      boxShadow: 'inset 0 0 0 1px var(--status-empty)',
    })
  })

  it('marks only the account today entry as current', () => {
    const { container } = render(
      <DayStrip
        scope="account"
        days={['not-scheduled', 'active', 'frozen', 'missed', 'today']}
        words={{ notScheduled: 'nothing due', active: 'active', frozen: 'protected', missed: 'missed', today: 'today' }}
        label="Account streak"
      />,
    )

    expect(container.querySelector('[data-state="not-scheduled"]')).toHaveStyle({ background: 'var(--bg-well)' })
    expect(screen.getByRole('img', { name: '1, nothing due' })).toHaveAttribute('data-state', 'not-scheduled')
    expect(container.querySelectorAll('[aria-current="date"]')).toHaveLength(1)
    expect(container.querySelector('[aria-current="date"]')).toHaveAttribute('data-state', 'today')
    expect(container.querySelector('[data-state="frozen"]')).toHaveStyle({
      background: 'var(--status-frozen)',
    })
  })
})

describe('DayCell', () => {
  it('renders a loggable button and presses once', () => {
    const onPress = vi.fn()
    render(<DayCell day={12} label="March 12" loggable words={cellWords} scheduled={4} done={1} onPress={onPress} />)

    const button = screen.getByRole('button', { name: 'March 12, partial 1 of 4' })
    fireEvent.click(button)
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(button).toHaveAttribute('data-outcome', 'partial')
  })

  it('renders read-only, unscheduled, and outside outcomes from counts', () => {
    const { container, rerender } = render(<DayCell day={14} label="March 14" words={cellWords} done={0} scheduled={0} />)
    const unscheduled = screen.getByRole('img', { name: 'March 14, not scheduled, read only' })
    expect(unscheduled).toHaveAttribute(
      'data-outcome',
      'not-scheduled',
    )
    expect(getComputedStyle(unscheduled.firstElementChild!).backgroundColor).toBe('rgba(0, 0, 0, 0)')

    rerender(<DayCell day={30} label="April 30" words={cellWords} outsideMonth />)
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
    expect(container.firstElementChild).toHaveAttribute('data-outside-month')
  })

  it('draws the partial arc from the exact completion fraction', () => {
    const { container, rerender } = render(
      <DayCell day={15} label="March 15" words={cellWords} scheduled={3} done={1} />,
    )
    expect(container.querySelectorAll('circle')[0]).toHaveAttribute('stroke', 'var(--status-empty)')
    const arc = () => container.querySelectorAll('circle')[1]!
    expect(arc()).toHaveAttribute('stroke-dasharray', '100 100')
    expect(Number(arc().getAttribute('stroke-dashoffset'))).toBeCloseTo(100 - (1 / 3) * 100)

    rerender(<DayCell day={15} label="March 15" words={cellWords} scheduled={3} done={2} />)
    expect(Number(arc().getAttribute('stroke-dashoffset'))).toBeCloseTo(100 - (2 / 3) * 100)
  })

  it('uses the quiet habit-history treatment for completed, missed, and unscheduled days', () => {
    const { container, rerender } = render(
      <DayCell day={15} label="March 15" words={cellWords} done={1} scheduled={1} habitHistory />,
    )
    expect(container.querySelector('[data-day-disc] > span:last-of-type')?.className).toContain('text-[var(--bg)]')
    expect(container.querySelector('span[style*="width: 3px"]')).toBeNull()

    rerender(<DayCell day={16} label="March 16" words={cellWords} done={0} scheduled={1} habitHistory />)
    const missedDot = container.querySelector('span[style*="width: 3px"]')
    expect(missedDot).toBeInTheDocument()
    expect(missedDot?.className).toContain('bg-[var(--status-empty)]')

    rerender(<DayCell day={17} label="March 17" words={cellWords} done={0} scheduled={0} habitHistory />)
    expect(container.querySelector('[data-outcome="not-scheduled"] [data-day-disc]')).toHaveStyle({ opacity: '0.4' })

    rerender(<DayCell day={18} label="March 18" words={cellWords} done={1} scheduled={1} habitHistory today />)
    expect(container.querySelector('[data-day-disc] > span:last-of-type')).toHaveStyle({ fontWeight: '500' })
  })
})

describe('MonthGrid', () => {
  describe('reserved month geometry in Chromium', () => {
    let browserLaunch: BrowserLaunch | undefined
    let browser: Browser

    registerChromeLaunchHook(beforeAll, async (launch) => {
      browserLaunch = launch
      browser = await browserLaunch
    })

    afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

    it.each([5, 6])('keeps 44px rows and 4px gaps across a %i-row month', async (rowCount) => {
      const { container } = render(
        <MonthGrid
          weekdayLabels={['S', 'M', 'T', 'W', 'T', 'F', 'S']}
          gap={4}
        >
          {Array.from({ length: rowCount * 7 }, (_, index) => (
            <span key={index} style={{ display: 'block', height: 44, width: 44 }}>{index + 1}</span>
          ))}
        </MonthGrid>,
      )
      const page = await browser.newPage()
      try {
        await page.setContent(`<style>.grid { display: grid; }</style>${container.innerHTML}`)
        await loadAppFonts(page)
        const measured = await page.getByTestId('month-grid-days').evaluate((grid) => {
          const children = [...grid.children]
          const rowTops = [...new Set(children.map((child) => child.getBoundingClientRect().top))]
          return {
            height: grid.getBoundingClientRect().height,
            rowSteps: rowTops.slice(1).map((top, index) => top - rowTops[index]!),
            childHeights: [...new Set(children.map((child) => child.getBoundingClientRect().height))],
          }
        })

        expect(measured.height).toBe(rowCount * 44 + (rowCount - 1) * 4)
        expect(measured.childHeights).toEqual([44])
        expect(measured.rowSteps).toHaveLength(rowCount - 1)
        for (const rowStep of measured.rowSteps) expect(rowStep).toBeCloseTo(48, 5)
      } finally {
        await page.close()
      }
    })
  })

  it('takes its columns from the weekday labels and renders children in order', () => {
    const { rerender } = render(
      <MonthGrid weekdayLabels={['M', 'T', 'W', 'T', 'F']} label="Work week">
        <span>one</span><span>two</span>
      </MonthGrid>,
    )
    expect(screen.getByRole('group', { name: 'Work week' })).toHaveAttribute('data-columns', '5')
    expect(screen.getByTestId('month-grid-days')).toHaveTextContent('onetwo')

    rerender(<MonthGrid weekdayLabels={['S', 'M', 'T', 'W', 'T', 'F', 'S']}><span>day</span></MonthGrid>)
    expect(screen.getByTestId('month-grid-days').parentElement).toHaveAttribute('data-columns', '7')
  })

  it('renders no header for an empty label list and keeps the children', () => {
    render(<MonthGrid weekdayLabels={[]}><span>day</span></MonthGrid>)
    expect(screen.queryByTestId('month-grid-header')).not.toBeInTheDocument()
    expect(screen.getByTestId('month-grid-days')).toHaveTextContent('day')
  })
})

describe('EventRow', () => {
  it('renders timed and all-day events as read-only rows', () => {
    const { rerender } = render(<EventRow time="09:00" title="Standup" source="Work" />)
    const row = screen.getByRole('img', { name: '09:00, Standup, Work' })
    for (const value of ['Standup', '09:00', 'Work']) expect(row).toHaveTextContent(value)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    rerender(<EventRow allDayLabel="All day" title="Holiday" source="Personal" />)
    expect(screen.getByRole('img', { name: 'All day, Holiday, Personal' })).toHaveAttribute('data-all-day')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
