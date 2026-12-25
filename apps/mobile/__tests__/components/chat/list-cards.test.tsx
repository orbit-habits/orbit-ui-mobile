import React, { Profiler } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Pressable, Text, View } from 'react-native'
import type { BlockFrameProps } from '@orbit/shared/contracts/blocks'
import {
  goalListCardFixture as goals,
  habitListCardFixture as habits,
} from '@orbit/shared/test-support/chat-fixtures'
import { GoalListCard } from '@/components/chat/goal-list-card'
import { HabitListCard } from '@/components/chat/habit-list-card'
import { renderedText } from '../../support/react-test-renderer'

const TestRenderer = require('react-test-renderer')
const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  mutate: vi.fn(),
  pending: false,
  timeZone: undefined as string | undefined,
  locale: 'en',
  occurrencesById: new Map<string, { isCompleted: boolean; isLoggedInRange: boolean }>(),
}))

vi.mock('expo-router', () => ({ useRouter: () => ({ push: mocks.push }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key, i18n: { language: mocks.locale } }) }))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }),
  useHabits: () => ({ data: { habitsById: mocks.occurrencesById } }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: mocks.mutate, mutateAsync: mocks.mutate, isPending: mocks.pending }) }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: mocks.timeZone } }) }))
vi.mock('@/components/chat/block-frame', () => ({
  BlockFrame: ({ title, count, items, body, actions }: BlockFrameProps) => <View>
    <Text>{title}</Text>
    <Text>{count}</Text>
    {body}
    {items.map((item) => <View key={item.id}>{item.label}{item.meta ? <Text>{item.meta}</Text> : null}{item.control}</View>)}
    {actions}
  </View>,
}))
vi.mock('@/lib/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/theme')>()
  return { ...actual, createTokensV2: () => new Proxy({}, { get: () => '#111111' }) }
})

function render(element: React.ReactElement) {
  let tree: any
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree
}

describe('Astra list cards on mobile', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.pending = false
    mocks.mutate.mockReset().mockImplementation(() => new Promise(() => {}))
    mocks.locale = 'en'
    mocks.occurrencesById.clear()
    for (const item of habits.items) {
      mocks.occurrencesById.set(item.id, { isCompleted: false, isLoggedInRange: false })
    }
  })

  it('uses the letter fallback without a repeated completion line', () => {
    const tree = render(<HabitListCard habitList={{ ...habits, items: [{ ...habits.items[0]!, emoji: null, status: 'done' }] }} />)
    expect(renderedText(tree.toJSON())).toContain('W')
    expect(renderedText(tree.toJSON())).not.toContain('chat.habitList.logged')
  })

  it.each([
    { timeZone: 'Pacific/Kiritimati', day: '2026-03-11' },
    { timeZone: 'Pacific/Pago_Pago', day: '2026-03-10' },
  ])('checks a habit on the day of the account in $timeZone when the list has no day', ({ timeZone, day }) => {
    vi.useFakeTimers({ now: new Date('2026-03-10T12:30:00Z') })
    mocks.timeZone = timeZone
    const tree = render(<HabitListCard habitList={{ ...habits, date: undefined }} />)
    TestRenderer.act(() => { tree.root.findByProps({ accessibilityLabel: 'chat.habitList.log:{"name":"Water"}' }).props.onPress() })
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({ date: day }))
    mocks.timeZone = undefined
    vi.useRealTimers()
  })

  it('logs from authoritative occurrence state, opens the habit, and pages the count', () => {
    const tree = render(<HabitListCard habitList={habits} />)
    expect(renderedText(tree.toJSON())).toContain('chat.habitList.count')
    expect(renderedText(tree.toJSON())).toContain('4')

    const open = tree.root.findByProps({ accessibilityLabel: 'chat.habitList.open:{"name":"Water"}' })
    TestRenderer.act(() => open.props.onPress())
    expect(mocks.push).toHaveBeenCalledWith({ pathname: '/habits/[id]', params: { id: 'habit-1' } })

    const log = tree.root.findByProps({ accessibilityLabel: 'chat.habitList.log:{"name":"Water"}' })
    TestRenderer.act(() => log.props.onPress())
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'habit-1', intent: 'log' }))

    expect(tree.root.findAllByProps({ accessibilityLabel: 'chat.habitList.more' })).toHaveLength(0)
    expect(renderedText(tree.toJSON())).toContain('4')
  })

  it('shows a logged recurring occurrence as done and unlogs it', () => {
    mocks.occurrencesById.set('habit-1', { isCompleted: false, isLoggedInRange: true })
    const tree = render(<HabitListCard habitList={habits} />)

    expect(tree.root.findAllByProps({ testID: 'habit-check' })[0].props.accessibilityLabel).toBe('chat.habitList.logged')
    const unlog = tree.root.findByProps({ accessibilityLabel: 'chat.habitList.unlog:{"name":"Water"}' })
    TestRenderer.act(() => unlog.props.onPress())
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({ habitId: 'habit-1', intent: 'unlog' }))
  })

  it.each([
    ['paints a press on the toggle', false],
    ['keeps the rest look on a pending toggle', true],
  ])('%s with no render', (_name, pending) => {
    let renders = 0
    const tree = render(<Profiler id="press" onRender={() => { renders += 1 }}><HabitListCard habitList={habits} /></Profiler>)
    const toggle = () => tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'chat.habitList.log:{"name":"Water"}')[0]!
    if (pending) TestRenderer.act(() => toggle().props.onPress())
    expect(toggle().props.disabled).toBe(pending)
    const look = () => JSON.stringify(tree.toJSON())
    const rest = look()
    const before = renders
    TestRenderer.act(() => toggle().props.onPressIn())
    const held = look()
    TestRenderer.act(() => toggle().props.onPressOut())
    expect(renders - before, 'renders for one press in and press out').toBe(0)
    expect(held === rest, 'the press leaves the look unchanged').toBe(pending)
    expect(look()).toBe(rest)
  })

  it('titles the all scope and explains an empty scope', () => {
    const all = render(<HabitListCard habitList={{ scope: 'all', items: [] }} />)
    expect(renderedText(all.toJSON())).toContain('chat.habitList.allTitle')
    expect(renderedText(all.toJSON())).toContain('chat.habitList.allEmpty')
    expect(renderedText(all.toJSON())).not.toContain('chat.habitList.count')
    const today = render(<HabitListCard habitList={{ scope: 'today', items: [] }} />)
    expect(renderedText(today.toJSON())).toContain('chat.habitList.title')
    expect(renderedText(today.toJSON())).toContain('chat.habitList.todayEmpty')
  })

  it('withholds the toggle when the occurrence is not authoritative', () => {
    mocks.occurrencesById.delete('habit-1')
    const tree = render(<HabitListCard habitList={habits} />)

    expect(tree.root.findAll((node: any) =>
      String(node.props?.accessibilityLabel).includes('chat.habitList.log') &&
      String(node.props?.accessibilityLabel).includes('Water'),
    )).toHaveLength(0)
  })

  it('opens a goal row in place and routes the progress action', () => {
    const onOpenGoal = vi.fn()
    const tree = render(<GoalListCard goalList={goals} onOpenGoal={onOpenGoal} />)
    const goal = tree.root.findAll((node: any) => typeof node.props?.onPress === 'function' && renderedText(node.props.children).includes('Run 10 km'))[0]
    TestRenderer.act(() => goal.props.onPress())
    expect(onOpenGoal).toHaveBeenCalledWith('goal-1')

    expect(renderedText(tree.toJSON())).not.toContain('chat.goalList.progressLink')
  })

  it('shows API goal tracking and projection', () => {
    mocks.locale = 'pt-BR'
    const tree = render(<GoalListCard goalList={{ items: [{ id: 'goal-1', title: 'Run 10 km', current: 4, target: 10, unit: 'km', trackingStatus: 'at_risk', projectedCompletionDate: '2026-10-12' }] }} />)
    expect(renderedText(tree.toJSON())).toContain('goals.metrics.atRisk')
    expect(renderedText(tree.toJSON())).toContain('12 de out. de 2026')
  })

  it.each([['on_track', 'onTrack'], ['at_risk', 'atRisk'], ['behind', 'behind'], ['no_deadline', 'noDeadline']] as const)('localizes %s tracking', (status, key) => {
    const tree = render(<GoalListCard goalList={{ items: [{ id: 'goal-1', title: 'Run 10 km', current: 4, target: 10, unit: 'km', trackingStatus: status }] }} />)
    expect(renderedText(tree.toJSON())).toContain(`goals.metrics.${key}`)
  })

  it('keeps older goal rows without a projection', () => {
    const tree = render(<GoalListCard goalList={goals} />)
    expect(renderedText(tree.toJSON())).not.toContain('chat.goalList.projected')
    expect(renderedText(tree.toJSON())).not.toContain('goals.metrics.')
  })
  it('locks only the pending habit while allowing another habit to log', () => {
    const tree = render(<HabitListCard habitList={habits} />)
    const first = tree.root.findByProps({ accessibilityLabel: 'chat.habitList.log:{"name":"Water"}' })
    TestRenderer.act(() => first.props.onPress())
    mocks.pending = true
    TestRenderer.act(() => tree.update(<HabitListCard habitList={habits} />))
    expect(first.props.disabled).toBe(true)
    const second = tree.root.findAllByType(Pressable).filter((node: import('react-test-renderer').ReactTestInstance) => String(node.props.accessibilityLabel).startsWith('chat.habitList.log'))[1]!
    expect(second.props.disabled).toBe(false)
    TestRenderer.act(() => second.props.onPress())
    expect(mocks.mutate).toHaveBeenCalledTimes(2)
  })
})

vi.mock('@/hooks/use-goals', () => ({ useGoals: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-recap', () => ({ useProgressRecap: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-gamification', () => ({ useStreakFreeze: () => ({ streakInfo: null, streakQuery: { isPending: false, isError: false, isRefetchError: false } }) }))
vi.mock('@/hooks/use-calendars', () => ({ useCalendars: () => ({ data: [] }) }))
vi.mock('@/hooks/use-calendar-events', () => ({ useCalendarEvents: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
