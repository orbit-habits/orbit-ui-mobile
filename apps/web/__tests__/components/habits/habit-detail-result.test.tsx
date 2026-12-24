import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, renderHook, screen, waitFor, act } from '@testing-library/react'
import { HabitDetailResultDialog, useHabitDetailResult } from '@/components/habits/habit-detail-result'

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, values?: Record<string, string>) => values?.date ? `${key}|${values.date}` : key,
}))

afterEach(cleanup)
const mascotState = () => document.querySelector('[data-result-dialog]')?.getAttribute('data-orbit-state')

describe('web habit detail result dialog', () => {
  it('states the new date after an accepted reschedule, with Orbit in Feliz and a way to Hoje', async () => {
    const onSeeToday = vi.fn()
    render(<HabitDetailResultDialog movedTo="Nov 20" onSeeToday={onSeeToday} onClose={vi.fn()} />)
    const dialog = await screen.findByRole('dialog', { name: 'result.title' })
    expect(dialog).toHaveAccessibleDescription('result.habit.rescheduled|Nov 20')
    expect(mascotState()).toBe('feliz')
    fireEvent.click(screen.getByRole('button', { name: 'result.seeToday' }))
    expect(onSeeToday).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape and renders nothing without a result', async () => {
    const onClose = vi.fn()
    const { container, rerender } = render(<HabitDetailResultDialog movedTo="Nov 20" onSeeToday={vi.fn()} onClose={onClose} />)
    await screen.findByRole('dialog')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    rerender(<HabitDetailResultDialog movedTo={null} onSeeToday={vi.fn()} onClose={onClose} />)
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('closes a reschedule in place or on Hoje, and a delete goes to Hoje with no dialog', () => {
    const goToToday = vi.fn()
    const on = renderHook(() => useHabitDetailResult(goToToday))
    act(() => on.result.current.rescheduled('20 November'))
    expect(on.result.current.movedTo).toBe('20 November')
    act(() => on.result.current.close())
    expect(on.result.current.movedTo).toBeNull()
    expect(goToToday).not.toHaveBeenCalled()
    act(() => on.result.current.rescheduled('21 November'))
    act(() => on.result.current.seeToday())
    expect(on.result.current.movedTo).toBeNull()
    expect(goToToday).toHaveBeenCalledOnce()
    act(() => on.result.current.deleted())
    expect(on.result.current).toMatchObject({ movedTo: null, gone: true })
    expect(goToToday).toHaveBeenCalledTimes(2)
  })
})
