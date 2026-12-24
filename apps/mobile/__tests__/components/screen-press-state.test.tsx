import { Profiler, type ReactElement } from 'react'
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { createMockGoal, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { CalendarGrid } from '@/app/(tabs)/calendar/_components/calendar-grid'
import { DayCell } from '@/components/dates/day-cell'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { GoalLane } from '@/components/goals/goal-lane'
import { createTokensV2 } from '@/lib/theme'

type Host = ReactTestRenderer['root']
const tokens = createTokensV2('purple', 'dark')
const styleOf = (host: Host) => StyleSheet.flatten(host.props.style as StyleProp<TextStyle & ViewStyle>)
const byTestId = (root: Host, testID: string) => root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID)[0]!
const faces = (root: Host) => root.findAll((node) => typeof node.type === 'string' && node.props['data-slot'] === 'press-scale')
const scaleOf = (face: Host) => (styleOf(face).transform as { scale: number }[] | undefined)?.[0]?.scale ?? 1
const control = (root: Host) => root.findAll((node) => typeof node.type === 'string' && String(node.type) === 'Pressable' && typeof node.props.onPressIn === 'function')[0]!

async function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  let renders = 0
  await act(() => { tree = create(<Profiler id="screen" onRender={() => { renders += 1 }}>{element}</Profiler>) })
  const press = async (phase: 'onPressIn' | 'onPressOut') => { await act(() => { (control(tree.root).props[phase] as () => void)() }) }
  return { tree, renders: () => renders, press }
}

function profileClient() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  client.setQueryData(profileKeys.detail(), createMockProfile())
  return client
}

const words = { none: 'none', partial: 'partial', full: 'full', notScheduled: 'not scheduled', of: 'of', today: 'today', readOnly: 'read only' }

describe('press state of the screens', () => {
  it('presses the goal line with no React render and opens the goal on a tap', async () => {
    const goal = createMockGoal({ id: 'g1', title: 'Run 100 km' })
    const onOpen = vi.fn()
    const { tree, renders, press } = await mount(<QueryClientProvider client={profileClient()}><GoalLane goal={goal} index={0} total={1} canReorder={false} isDragging={false} sweepFrom={null}
      onDrag={vi.fn()} onMove={vi.fn()} onOpen={onOpen} onRegister={vi.fn()} /></QueryClientProvider>)
    const before = renders()
    await press('onPressIn')
    await press('onPressOut')
    expect(renders() - before).toBe(0)
    await act(() => { (control(tree.root).props.onPress as () => void)() })
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('scales a tab on press with no React render', async () => {
    const items = [{ id: 'today', label: 'Today', icon: () => <View /> }, { id: 'progress', label: 'Progress', icon: () => <View /> }]
    const { tree, renders, press } = await mount(<BottomTabBar items={items} activeId="progress" onSelect={vi.fn()} label="Navigation" />)
    const tabFaces = () => faces(control(tree.root))
    const before = renders()
    await press('onPressIn')
    expect(tabFaces().map(scaleOf)).toEqual([0.96])
    await press('onPressOut')
    expect(tabFaces().map(scaleOf)).toEqual([1])
    expect(renders() - before).toBe(0)
  })

  it('fills a loggable day on press with no React render', async () => {
    const { tree, renders, press } = await mount(<DayCell day={12} done={3} scheduled={3} loggable label="Friday, Sep 12" words={words} onPress={vi.fn()} />)
    const fills = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'day-press-fill').map((fill) => styleOf(fill).backgroundColor)
    const circle = () => styleOf(byTestId(tree.root, 'day-circle')).backgroundColor
    const before = renders()
    await press('onPressIn')
    expect(fills()).toEqual([tokens.bgHover, tokens.bgHover])
    expect(circle()).toBe('transparent')
    await press('onPressOut')
    expect(fills()).toEqual(['transparent', 'transparent'])
    expect(circle()).toBe(tokens.bgWell)
    expect(renders() - before).toBe(0)
  })

  it('scales a calendar day on press with no React render and selects it on a tap', async () => {
    const day = { date: new Date(2026, 8, 10), dateStr: '2026-09-10', day: 10, isCurrentMonth: true, isToday: false, entries: [], completedCount: 1, totalCount: 1, completionRatio: 1 }
    const onSelectDay = vi.fn()
    const { tree, renders, press } = await mount(<CalendarGrid gridDays={[day]} weekdayHeaders={[]} selectedDay={null} onSelectDay={onSelectDay}
      dayLabel={() => 'day'} todayKey="2026-09-11" />)
    const dayFaces = () => faces(control(tree.root))
    const before = renders()
    await press('onPressIn')
    expect(dayFaces().map(scaleOf)).toEqual([0.96])
    await press('onPressOut')
    expect(dayFaces().map(scaleOf)).toEqual([1])
    expect(renders() - before).toBe(0)
    await act(() => { (control(tree.root).props.onPress as () => void)() })
    expect(onSelectDay).toHaveBeenCalledWith('2026-09-10')
  })

})
