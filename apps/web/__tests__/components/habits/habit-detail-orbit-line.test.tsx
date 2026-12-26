import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { IntlMessageFormat } from 'intl-messageformat'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { HabitRecentTurns } from '@orbit/shared/utils'
import { HabitDetailOrbitLine, useHabitAsk } from '@/components/habits/habit-detail-orbit-line'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string | number>) => values?.done === undefined ? key : `${key}:${values.done}/${values.total}`,
}))

const habit = { id: 'habit-1', title: 'Read' } as NormalizedHabit
const recent = (done: number, unit: HabitRecentTurns['unit'] = 'day', total = 7): HabitRecentTurns => ({ unit, every: 1, done, total })

afterEach(() => {
  cleanup()
  useChatStore.getState().setDraft('')
  useUIStore.setState({ astraConversationOpen: false })
})

describe('web habit detail Orbit line', () => {
  it('states how many of the last 7 days the habit was done, as text', () => {
    render(<HabitDetailOrbitLine habit={habit} recent={recent(5)} />)
    expect(screen.getByText('habits.detail.orbit.turns.day:5/7')).toBeInTheDocument()
  })

  it('says that the person avoided a habit to avoid, and never that they did it', () => {
    render(<HabitDetailOrbitLine habit={{ ...habit, isBadHabit: true }} recent={recent(7)} />)
    expect(screen.getByText('habits.detail.orbit.turnsFree.day:7/7')).toBeInTheDocument()
    expect(screen.queryByText(/orbit\.turns\./)).toBeNull()
    expect(new IntlMessageFormat(ptBR.habits.detail.orbit.turnsFree.day, 'pt-BR').format({ done: 7 })).toBe('Você evitou isso em 7 dos últimos 7 dias.')
    expect(new IntlMessageFormat(en.habits.detail.orbit.turnsFree.day, 'en').format({ done: 7 })).toBe('You avoided this on 7 of the last 7 days.')
  })

  it('never counts a miss: a week with nothing done shows no number', () => {
    render(<HabitDetailOrbitLine habit={habit} recent={null} />)
    expect(screen.queryByText(/orbit\.turns/)).toBeNull()
  })

  it('holds the place of its line until the turns are known, and says nothing in it', () => {
    const { container, rerender } = render(<HabitDetailOrbitLine habit={habit} recent={null} keepsRoom />)
    expect(container.querySelector('[aria-hidden="true"] .k-lead')).not.toBeNull()
    rerender(<HabitDetailOrbitLine habit={habit} recent={recent(5)} keepsRoom />)
    expect(container.querySelectorAll('.k-lead')).toHaveLength(1)
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('names the unit of the habit in both languages', () => {
    render(<HabitDetailOrbitLine habit={habit} recent={recent(4, 'week', 8)} />)
    expect(screen.getByText('habits.detail.orbit.turns.week:4/8')).toBeInTheDocument()
    const say = (text: string, locale: string, values: Record<string, number>) => new IntlMessageFormat(text, locale).format(values)
    const [ptWords, enWords] = [ptBR.habits.detail, en.habits.detail]
    expect(say(ptWords.orbit.turns.week, 'pt-BR', { done: 4, total: 8 })).toBe('Você fez isso em 4 das últimas 8 semanas.')
    expect(say(ptWords.orbit.turns.week, 'pt-BR', { done: 1, total: 1 })).toBe('Você fez isso nesta semana.')
    expect(say(enWords.orbit.turnsFree.monthBlock, 'en', { done: 2, total: 4, every: 2 })).toBe('You avoided this in 2 of the last 4 periods of 2 months.')
    expect([0, 1, 9].map((count) => say(ptWords.ring.week, 'pt-BR', { count }))).toEqual(['Nenhuma semana ainda', '1 semana', 'Últimas 9 semanas'])
    expect([0, 1, 9].map((count) => say(ptWords.ring.month, 'pt-BR', { count }))).toEqual(['Nenhum mês ainda', '1 mês', 'Últimos 9 meses'])
    expect(say(enWords.ring.weekBlock, 'en', { count: 5, every: 2 })).toBe('Last 5 periods of 2 weeks')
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
