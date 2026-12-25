import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
afterEach(cleanup)

const row = () => screen.getByTestId('habit-row')

describe('a done habit in a list', () => {
  it('is quiet and struck out in the frame of the press', () => {
    render(<HabitRow habit={createMockHabit({ title: 'Read ten pages' })} fillsCheckAtPress actions={{ onLog: () => new Promise(() => {}) }} />)
    expect(row()).not.toHaveAttribute('data-done')
    fireEvent.click(screen.getByTestId('habit-status-toggle'))
    expect(row()).toHaveAttribute('data-done')
    expect(row().querySelector('[data-habit-row-title-block] > :first-child')).toHaveClass('text-[var(--habit-row-meta-color)]')
  })

  it.each([false, true])('keeps the line through the name in a selection, selecting=%s', (selectMode) => {
    render(<HabitRow habit={createMockHabit({ isLoggedInRange: true })} state="done" selectMode={selectMode} />)
    expect(row()).toHaveAttribute('data-done')
  })

  it('never strikes out a habit to avoid, because a slip is not a habit that is done', () => {
    render(<HabitRow habit={createMockHabit({ isBadHabit: true, isLoggedInRange: true })} state="bad" />)
    expect(row()).not.toHaveAttribute('data-done')
  })
})

describe('a habit to avoid', () => {
  it.each([
    { slipped: false, sign: 'open', color: 'var(--fg-2)', ring: '' },
    { slipped: true, sign: 'logged', color: 'var(--fg-1)', ring: 'var(--fg-1)' },
  ])('shows its sign with no red, slipped=$slipped', ({ slipped, sign, color, ring }) => {
    render(<HabitRow habit={createMockHabit({ isBadHabit: true, isLoggedInRange: slipped })} state="bad" meta={slipped ? [{ kind: 'bad', label: 'Slipped' }] : []} />)
    expect(row().querySelector(`[data-habit-check-slip="${sign}"]`)).toHaveAttribute('stroke', color)
    expect(row().querySelector<HTMLElement>('[data-habit-check]')!.style.boxShadow).toContain(ring)
    expect(row().querySelectorAll('[data-habit-check]')).toHaveLength(1)
    expect(row().outerHTML).not.toContain('status-bad')
  })
})

describe('the height of a row', () => {
  it.each([
    { name: 'a sub-habit', props: { child: true, depth: 1 as const } },
    { name: 'a row of a selection', props: { selectMode: true } },
    { name: 'a sub-habit of a selection', props: { selectMode: true, child: true, depth: 1 as const } },
  ])('is at least 50 for $name', ({ props }) => {
    render(<HabitRow habit={createMockHabit()} {...props} />)
    expect(Number.parseFloat(row().style.minHeight)).toBeGreaterThanOrEqual(50)
  })
})
