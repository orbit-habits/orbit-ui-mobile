import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HABIT_CREATE_DOTS } from '@orbit/shared/utils'
import { HabitFlowWaiting } from '@/components/habits/guided/habit-flow-waiting'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string, values?: Record<string, number>) => (values ? `${key} ${values.position}/${values.total}` : key) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn() }) }))

describe('the page of a new habit while its parts load', () => {
  it('shows the dots of the flow, the place of Orbit, two title lines and the panel, with a working close control', () => {
    const onClose = vi.fn()
    const { container } = render(<HabitFlowWaiting onClose={onClose} />)
    const page = container.querySelector('[data-page-skeleton="flow"]')!
    expect(page).toHaveAttribute('aria-busy', 'true')
    const dots = screen.getByRole('progressbar', { name: `habits.flow.progress 1/${HABIT_CREATE_DOTS}` })
    expect(dots.querySelectorAll('i')).toHaveLength(HABIT_CREATE_DOTS)
    expect(page.querySelector('.k-sky .k-load-orbit')).not.toBeNull()
    expect(page.querySelectorAll('.k-mid .k-ask i')).toHaveLength(2)
    expect(page.querySelector('.k-desk[data-paper="flip"] i[data-pill]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'habits.flow.close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
