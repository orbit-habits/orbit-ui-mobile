import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { BlockFrameProps } from '@orbit/shared/contracts/blocks'
import {
  goalListCardFixture as goals,
  habitListCardFixture as habits,
} from '@orbit/shared/test-support/chat-fixtures'
import { GoalListCard } from '@/components/chat/goal-list-card'
import { HabitListCard } from '@/components/chat/habit-list-card'

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  mutate: vi.fn(),
  pending: false,
  timeZone: undefined as string | undefined,
  locale: 'en-US',
  occurrencesById: new Map<string, { isCompleted: boolean; isLoggedInRange: boolean }>(),
}))

vi.mock('next-intl', () => ({
  useLocale: () => mocks.locale,
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }))
vi.mock('@/hooks/use-habits', () => ({
  useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }),
  useHabits: () => ({ data: { habitsById: mocks.occurrencesById } }),
  useLogHabit: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutate, isPending: mocks.pending }),
}))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }),
  useHabits: () => ({ data: { habitsById: mocks.occurrencesById } }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutate, isPending: mocks.pending }) }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: mocks.timeZone } }) }))
vi.mock('@/components/chat/block-frame', () => ({
  BlockFrame: ({ title, count, items, body, actions }: BlockFrameProps) => <section>
    <h2>{title}</h2>
    <p>{count}</p>
    {body}
    {items.map((item) => <div key={item.id}>{item.label}{item.meta}{item.control}</div>)}
    {actions}
  </section>,
}))

describe('Astra list cards on web', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.pending = false
    mocks.mutate.mockReset().mockImplementation(() => new Promise(() => {}))
    mocks.locale = 'en-US'
    mocks.occurrencesById.clear()
    for (const item of habits.items) {
      mocks.occurrencesById.set(item.id, { isCompleted: false, isLoggedInRange: false })
    }
  })

  it('uses the habit letter fallback and keeps completion status out of the meta line', () => {
    render(<HabitListCard habitList={{ ...habits, read: { queryId: 'query', queryFamily: 'habits', scope: {}, revision: '1', completeness: 'complete', refreshToken: 'token' }, items: [{ ...habits.items[0]!, emoji: null, status: 'done' }] }} />)
    expect(screen.getByText('W')).toBeInTheDocument()
    expect(screen.queryByText('chat.habitList.logged')).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'chat.habitList.pending' })).toHaveAttribute('data-status', 'empty')
  })

  it.each([
    { timeZone: 'Pacific/Kiritimati', day: '2026-03-11' },
    { timeZone: 'Pacific/Pago_Pago', day: '2026-03-10' },
  ])('checks a habit on the day of the account in $timeZone when the list has no day', ({ timeZone, day }) => {
    vi.useFakeTimers({ now: new Date('2026-03-10T12:30:00Z') })
    mocks.timeZone = timeZone
    render(<HabitListCard habitList={{ ...habits, date: undefined }} />)
    fireEvent.click(screen.getByRole('button', { name: /chat\.habitList\.log.*Water/ }))
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({ date: day }))
    mocks.timeZone = undefined
    vi.useRealTimers()
  })

  it('logs from authoritative occurrence state, opens the habit, and pages the count', () => {
    render(<HabitListCard habitList={habits} />)

    expect(screen.getByText('chat.habitList.count:{"shown":4,"total":4}')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /chat\.habitList\.open.*Water/ }))
    expect(mocks.push).toHaveBeenCalledWith('/habits/habit-1')

    fireEvent.click(screen.getByRole('button', { name: /chat\.habitList\.log.*Water/ }))
    expect(mocks.mutate).toHaveBeenNthCalledWith(1, { habitId: 'habit-1', date: expect.any(String), intent: 'log' })

    expect(screen.queryByRole('button', { name: 'chat.habitList.more' })).not.toBeInTheDocument()
    expect(screen.getByText('chat.habitList.count:{"shown":4,"total":4}')).toBeInTheDocument()
  })

  it('shows a logged recurring occurrence as done and unlogs it', () => {
    mocks.occurrencesById.set('habit-1', { isCompleted: false, isLoggedInRange: true })
    render(<HabitListCard habitList={habits} />)

    expect(screen.getByRole('img', { name: 'chat.habitList.logged' })).toHaveAttribute('data-status', 'done')
    fireEvent.click(screen.getByRole('button', { name: /chat\.habitList\.unlog.*Water/ }))
    expect(mocks.mutate).toHaveBeenCalledWith({ habitId: 'habit-1', date: expect.any(String), intent: 'unlog' })
  })

  it('titles the all scope and explains an empty scope', () => {
    const view = render(<HabitListCard habitList={{ scope: 'all', items: [] }} />)
    expect(screen.getByRole('heading', { name: 'chat.habitList.allTitle' })).toBeInTheDocument()
    expect(screen.getByText('chat.habitList.allEmpty')).toBeInTheDocument()
    expect(screen.queryByText(/chat\.habitList\.count/)).not.toBeInTheDocument()
    view.rerender(<HabitListCard habitList={{ scope: 'today', items: [] }} />)
    expect(screen.getByRole('heading', { name: 'chat.habitList.title' })).toBeInTheDocument()
    expect(screen.getByText('chat.habitList.todayEmpty')).toBeInTheDocument()
  })

  it('withholds the toggle when the occurrence is not authoritative', () => {
    mocks.occurrencesById.delete('habit-1')
    render(<HabitListCard habitList={habits} />)

    expect(screen.queryByRole('button', { name: /chat\.habitList\.(?:log|unlog).*Water/ })).not.toBeInTheDocument()
  })

  it('opens a goal row in place and routes the progress action', () => {
    const onOpenGoal = vi.fn()
    render(<GoalListCard goalList={goals} onOpenGoal={onOpenGoal} />)

    fireEvent.click(screen.getByRole('button', { name: 'Run 10 km' }))
    expect(onOpenGoal).toHaveBeenCalledWith('goal-1')
    expect(screen.queryByRole('button', { name: 'chat.goalList.progressLink' })).not.toBeInTheDocument()
  })

  it('shows API goal tracking and a localized projection without changing older rows', () => {
    const original = render(<GoalListCard goalList={goals} />)
    const oldRow = original.container.innerHTML
    expect(oldRow).not.toContain('badge')
    const explicitMissing = { items: goals.items.map((item) => ({ ...item, trackingStatus: undefined, projectedCompletionDate: undefined })) }
    original.rerender(<GoalListCard goalList={explicitMissing} />)
    expect(original.container.innerHTML).toBe(oldRow)
    original.unmount()
    mocks.locale = 'pt-BR'
    render(<GoalListCard goalList={{ items: [{ id: 'goal-1', title: 'Run 10 km', current: 4, target: 10, unit: 'km', trackingStatus: 'at_risk', projectedCompletionDate: '2026-10-12' }] }} />)
    expect(screen.getByText('goals.metrics.atRisk')).toBeInTheDocument()
    expect(screen.getByText(/12 de out\. de 2026/)).toBeInTheDocument()
  })

  it.each([['on_track', 'onTrack'], ['at_risk', 'atRisk'], ['behind', 'behind'], ['no_deadline', 'noDeadline']] as const)('localizes %s tracking', (status, key) => {
    render(<GoalListCard goalList={{ items: [{ id: 'goal-1', title: 'Run 10 km', current: 4, target: 10, unit: 'km', trackingStatus: status }] }} />)
    expect(screen.getByText(`goals.metrics.${key}`)).toBeInTheDocument()
  })
  it('locks only the pending habit while allowing another habit to log', () => {
    const view = render(<HabitListCard habitList={habits} />)
    fireEvent.click(screen.getByRole('button', { name: /chat.habitList.log.*Water/ }))
    mocks.pending = true
    view.rerender(<HabitListCard habitList={habits} />)
    expect(screen.getByRole('button', { name: /chat.habitList.log.*Water/ })).toBeDisabled()
    const second = screen.getAllByRole('button', { name: /chat.habitList.log/ })[1]!
    expect(second).toBeEnabled()
    fireEvent.click(second)
    expect(mocks.mutate).toHaveBeenCalledTimes(2)
  })
})

vi.mock('@/hooks/use-goals', () => ({ useGoals: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-recap', () => ({ useProgressRecap: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-gamification', () => ({ useStreakFreeze: () => ({ streakInfo: null, streakQuery: { isPending: false, isError: false, isRefetchError: false } }) }))
vi.mock('@/hooks/use-calendars', () => ({ useCalendars: () => ({ data: [] }) }))
vi.mock('@/hooks/use-calendar-events', () => ({ useCalendarEvents: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
