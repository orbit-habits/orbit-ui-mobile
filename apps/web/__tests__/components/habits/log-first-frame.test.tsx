import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
afterEach(cleanup)

const habit = createMockHabit({ id: 'habit-1', title: 'Read', isCompleted: false, isLoggedInRange: false })
const check = () => document.querySelector('[data-habit-check]')!
const press = () => act(() => { fireEvent.click(check().closest('button')!) })

describe('the first frame of a press on the check', () => {
  it('fills the check before the write starts and keeps it while the answer is held', async () => {
    const write = vi.fn(() => new Promise<void>(() => {}))
    render(<HabitRow habit={habit} state="empty" fillsCheckAtPress actions={{ onLog: write }} />)

    press()
    expect(check()).toHaveAttribute('data-status', 'done')
    expect(write).not.toHaveBeenCalled()

    await waitFor(() => expect(write).toHaveBeenCalledOnce())
    expect(check()).toHaveAttribute('data-status', 'done')
  })

  it('empties the check when the write ends with no change', async () => {
    render(<HabitRow habit={habit} state="empty" fillsCheckAtPress actions={{ onLog: () => Promise.resolve() }} />)

    press()
    expect(check()).toHaveAttribute('data-status', 'done')

    await waitFor(() => expect(check()).toHaveAttribute('data-status', 'empty'))
  })

  it('gives way to the habit that the caches answer with', () => {
    const view = render(<HabitRow habit={habit} state="empty" fillsCheckAtPress actions={{ onLog: () => new Promise<void>(() => {}) }} />)

    press()
    view.rerender(<HabitRow habit={{ ...habit }} state="empty" fillsCheckAtPress actions={{}} />)

    expect(check()).toHaveAttribute('data-status', 'empty')
  })
})
