import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { IntlMessageFormat } from 'intl-messageformat'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { HabitDayValue } from '@orbit/shared/contracts/dates'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { HabitDetailOrbitLine, useHabitAsk } from '@/components/habits/habit-detail-orbit-line'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string | number>) => values?.done === undefined ? key : `${key}:${values.done}`,
}))

const habit = { id: 'habit-1', title: 'Read' } as NormalizedHabit
const week = (done: number): HabitDayValue[] => [...Array.from({ length: 30 - 7 }, () => 'done' as const), ...Array.from({ length: 7 }, (_, index) => (index < done ? 'done' as const : 'missed' as const))]

afterEach(() => {
  cleanup()
  useChatStore.getState().setDraft('')
  useUIStore.setState({ astraConversationOpen: false })
})

describe('web habit detail Orbit line', () => {
  it('states how many of the last 7 days the habit was done, as text', () => {
    render(<HabitDetailOrbitLine habit={habit} days={week(5)} />)
    expect(screen.getByText('habits.detail.orbit.lastSevenDays:5')).toBeInTheDocument()
  })

  it('says that the person avoided a habit to avoid, and never that they did it', () => {
    render(<HabitDetailOrbitLine habit={{ ...habit, isBadHabit: true }} days={week(7)} />)
    expect(screen.getByText('habits.detail.orbit.lastSevenDaysFree:7')).toBeInTheDocument()
    expect(screen.queryByText(/orbit\.lastSevenDays:/)).toBeNull()
    expect(new IntlMessageFormat(ptBR.habits.detail.orbit.lastSevenDaysFree, 'pt-BR').format({ done: 7 })).toBe('Você evitou isso em 7 dos últimos 7 dias.')
    expect(new IntlMessageFormat(en.habits.detail.orbit.lastSevenDaysFree, 'en').format({ done: 7 })).toBe('You avoided this on 7 of the last 7 days.')
  })

  it('never counts a miss: a week with nothing done shows no number', () => {
    render(<HabitDetailOrbitLine habit={habit} days={week(0)} />)
    expect(screen.queryByText(/lastSevenDays/)).toBeNull()
  })

  it('shows no line before the days are known', () => {
    render(<HabitDetailOrbitLine habit={habit} days={undefined} />)
    expect(screen.queryByText(/lastSevenDays/)).toBeNull()
  })
})

describe('web habit detail asks to Orbit', () => {
  it('opens the review conversation with the seed of the habit', () => {
    const { result } = renderHook(() => useHabitAsk(habit))
    result.current('review')
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    expect(useChatStore.getState().draft).toBe('habits.detail.askAstraSeedDefault')
  })

  it.each(['pause', 'rename'] as const)('opens the conversation for the %s request', (kind) => {
    const { result } = renderHook(() => useHabitAsk(habit))
    result.current(kind)
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    expect(useChatStore.getState().draft).toContain(kind === 'pause' ? 'pauseThisWeek' : 'rename')
  })
})
