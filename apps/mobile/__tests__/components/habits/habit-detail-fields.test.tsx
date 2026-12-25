import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { HabitDetailFields } from '@/components/habits/habit-detail-fields'
import { ListRow } from '@/components/ui/list-row'
import { GoalPageOverlay } from '@/components/goals/goal-page-overlay'
const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
const push = vi.hoisted(() => vi.fn())
vi.mock('expo-router', () => ({ useRouter: () => ({ push }), useIsFocused: () => true }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (time: string) => time }) }))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: (props: { goalId: string }) => createElement('GoalDetail', props) }))

const writes: string[] = []
beforeEach(() => {
  push.mockClear()
  writes.length = 0
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if ((init?.method ?? 'GET') !== 'GET') writes.push(input instanceof Request ? input.url : input.toString())
    return Promise.resolve(Response.json({ error: 'No' }, { status: 500 }))
  })
})
afterEach(() => { vi.unstubAllGlobals() })

function render(habit: ReturnType<typeof createMockHabit>, onEdit = vi.fn(), hasProAccess = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', hasProAccess }))
  let tree!: import('react-test-renderer').ReactTestRenderer
  void act(() => { tree = create(<QueryClientProvider client={client}><HabitDetailFields habit={habit} onEdit={onEdit} /></QueryClientProvider>) })
  return { tree, rows: tree.root.findAll((node) => node.type === ListRow), onEdit }
}

describe('habit read facts', () => {
  it('retains the start, the end date and linked goal navigation without draft controls', () => {
    const { tree, rows } = render(createMockHabit({ endDate: '2027-01-01', linkedGoals: [{ id: 'goal-1', title: 'Read books' }] }))
    expect(rows.some((row) => row.props.title === 'habits.detail.startedOn' && row.props.readOnly)).toBe(true)
    expect(tree.root.findAll((node) => String(node.type) === 'TextInput')).toHaveLength(0)
    void act(() => (rows.find((row) => row.props.value === 'Read books')!.props.onClick as () => void)())
    expect(tree.root.findAll((node) => node.type === GoalPageOverlay)[0]!.props.goalId).toBe('goal-1')
    void act(() => tree.update(<></>))
  })

  it('always shows reminders, goals and tags, with a quiet none that opens the editor', () => {
    const { rows, onEdit } = render(createMockHabit({ linkedGoals: [], tags: [] }))
    const none = ['habits.detail.noneReminders', 'habits.detail.noneGoals', 'habits.detail.noneTags']
    for (const value of none) void act(() => (rows.find((row) => row.props.value === value)!.props.onClick as () => void)())
    expect(onEdit).toHaveBeenCalledTimes(3)
  })

  it.each([[null, 'reminderKind'], ['08:00', 'reminder']])('with the time %s opens the reminder question %s, which never names an empty hour', (dueTime, step) => {
    const { rows, onEdit } = render(createMockHabit({ dueTime, reminderEnabled: false }))
    void act(() => (rows.find((row) => row.props.title === 'habits.detail.reminders')!.props.onClick as () => void)())
    expect(onEdit).toHaveBeenCalledWith(step)
  })

  it('says which day each reminder rings', () => {
    const { rows } = render(createMockHabit({ dueTime: null, reminderEnabled: true, reminderTimes: [], scheduledReminders: [{ when: 'day_before', time: '20:00' }, { when: 'same_day', time: '08:00' }] }))
    expect(rows.find((row) => row.props.title === 'habits.detail.reminders')!.props.description).toBe('20:00, habits.detail.reminderDayBefore · 08:00, habits.detail.reminderSameDay')
  })

  it('says the year of a day that is not in this year', () => {
    const { rows } = render(createMockHabit({ startDate: '2019-03-04', endDate: '2091-01-01' }))
    expect(rows.find((row) => row.props.title === 'habits.detail.startedOn')!.props.value).toContain('2019')
    expect(rows.find((row) => row.props.title === 'habits.form.endDate')!.props.value).toContain('2091')
  })

  const turnOn = (rows: ReturnType<typeof render>['rows']) => act(async () => { (rows.find((row) => row.props.title === 'habits.detail.slipAlert')!.props.toggle as { onChange: (next: boolean) => void }).onChange(true); await Promise.resolve() })

  it('opens the plans, and sends nothing, when a free account turns the slip alert on', async () => {
    const { rows } = render(createMockHabit({ isBadHabit: true, slipAlertEnabled: false }), vi.fn(), false)
    await turnOn(rows)
    expect(push).toHaveBeenCalledWith('/upgrade')
    expect(writes).toEqual([])
  })

  it('does not fail when an older response gives the start as a full instant', () => {
    const { rows } = render(createMockHabit({ startDate: undefined, createdAtUtc: '2026-08-01T12:00:00Z' }))
    expect(rows.length).toBeGreaterThan(3)
  })
})
