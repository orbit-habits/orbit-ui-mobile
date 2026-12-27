import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { calendarSlideMotion } from '@orbit/shared/utils'
import { TodayDaySlide } from '@/components/today/today-day-slide'

const slide = vi.hoisted(() => ({ reduced: false, animate: vi.fn() }))
vi.mock('@/hooks/use-viewport-match', () => ({ useViewportMatch: () => slide.reduced }))
vi.mock('motion/react', async (importOriginal) => ({ ...await importOriginal<typeof import('motion/react')>(), animate: slide.animate }))

afterEach(() => { cleanup(); slide.reduced = false; slide.animate.mockReset() })

const day = (dateStr: string, enabled = true) => <TodayDaySlide dateStr={dateStr} enabled={enabled}><p>list</p></TodayDaySlide>

describe('web Hoje day change', () => {
  it('slides the list of the new day with the calendar tokens', () => {
    const view = render(day('2026-11-14'))
    expect(slide.animate).not.toHaveBeenCalled()
    view.rerender(day('2026-11-15'))
    expect(slide.animate).toHaveBeenCalledOnce()
    expect(slide.animate.mock.calls[0]![2]).toEqual({ duration: calendarSlideMotion.duration / 1000, ease: calendarSlideMotion.easing })
    view.rerender(day('2026-11-13'))
    expect(slide.animate).toHaveBeenCalledTimes(2)
    expect(screen.getByText('list')).toBeInTheDocument()
  })

  it('shows the new day at once under reduced motion', () => {
    slide.reduced = true
    const view = render(day('2026-11-14'))
    view.rerender(day('2026-11-15'))
    expect(slide.animate).not.toHaveBeenCalled()
    expect(screen.getByText('list')).toBeInTheDocument()
  })

  it('adds no slide and no turn outside the Today view', () => {
    const other = render(day('2026-11-14', false))
    other.rerender(day('2026-11-15', false))
    expect(slide.animate).not.toHaveBeenCalled()
  })
})
