import { Profiler, type ReactElement } from 'react'
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { CalendarGrid } from '@/app/(tabs)/calendar/_components/calendar-grid'
import { AboutAccountFact } from '@/components/profile/about-account-fact'
import { DayCell } from '@/components/dates/day-cell'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { OnboardingCreateHabit } from '@/components/onboarding/onboarding-create-habit'
import { GoalCard } from '@/components/progress/goals/goal-card'
import { TodayAstraLine } from '@/components/today/today-astra-line'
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

const words = { none: 'none', partial: 'partial', full: 'full', notScheduled: 'not scheduled', of: 'of', today: 'today', readOnly: 'read only' }

describe('press state of the screens', () => {
  it('lights the About account fill and label on press with no React render', async () => {
    const { tree, renders, press } = await mount(<AboutAccountFact label="Account" value="me@example.com" labelColor={tokens.fg3} />)
    const fill = () => styleOf(byTestId(tree.root, 'about-account-fill')).backgroundColor
    const label = () => styleOf(byTestId(tree.root, 'about-fact-account-label')).color
    const chevron = () => styleOf(byTestId(tree.root, 'about-account-chevron-pressed')).opacity
    const before = renders()
    await press('onPressIn')
    expect([fill(), label(), chevron()]).toEqual([tokens.bgHover, tokens.fg2, 1])
    await press('onPressOut')
    expect([fill(), label(), chevron()]).toEqual(['transparent', tokens.fg3, 0])
    expect(renders() - before).toBe(0)
  })

  it('presses the goal card surface with no React render', async () => {
    const goal = createMockGoal({ id: 'g1', title: 'Run 100 km' })
    const { tree, renders, press } = await mount(<GoalCard goal={goal} index={0} total={1} canReorder={false} isDragging={false} sweepFrom={null}
      onMove={vi.fn()} onOpen={vi.fn()} onRegister={vi.fn()} tokens={tokens} />)
    const face = () => faces(tree.root)[0]!
    const before = renders()
    await press('onPressIn')
    expect(styleOf(face()).backgroundColor).toBe(tokens.bgHover)
    expect(faces(tree.root).map(scaleOf)).toEqual([0.96])
    await press('onPressOut')
    expect(styleOf(face()).backgroundColor).toBe(tokens.bgCard)
    expect(faces(tree.root).map(scaleOf)).toEqual([1])
    expect(renders() - before).toBe(0)
  })

  it('scales a tab and lights its indicator on press with no React render', async () => {
    const items = [{ id: 'today', label: 'Today', icon: () => <View /> }, { id: 'progress', label: 'Progress', icon: () => <View /> }]
    const { tree, renders, press } = await mount(<BottomTabBar items={items} activeId="progress" onSelect={vi.fn()} label="Navigation" />)
    const indicator = () => styleOf(byTestId(tree.root, 'tab-indicator-today')).backgroundColor
    const tabFaces = () => faces(control(tree.root))
    const before = renders()
    await press('onPressIn')
    expect(indicator()).toBe(tokens.bgHover)
    expect(tabFaces().map(scaleOf)).toEqual([0.96, 0.96])
    await press('onPressOut')
    expect(indicator()).toBe('transparent')
    expect(tabFaces().map(scaleOf)).toEqual([1, 1])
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

  it('fills a calendar grid day on press with no React render', async () => {
    const day = { date: new Date(2026, 8, 10), dateStr: '2026-09-10', day: 10, isCurrentMonth: true, isToday: false, entries: [], completedCount: 1, totalCount: 1, completionRatio: 1 }
    const { tree, renders, press } = await mount(<CalendarGrid gridDays={[day]} weekdayHeaders={[]} selectedDay={null} onSelectDay={vi.fn()}
      language="en" t={(key) => key} tokens={tokens} todayKey="2026-09-11" />)
    const fills = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'day-press-fill').map((fill) => styleOf(fill).backgroundColor)
    const before = renders()
    await press('onPressIn')
    expect(fills()).toEqual([tokens.bgHover, tokens.bgHover])
    await press('onPressOut')
    expect(renders() - before).toBe(0)
    expect(fills()).toEqual(['transparent', 'transparent'])
  })

  it('scales the onboarding proposal on press with no React render', async () => {
    const schedule = { frequencyUnit: 'Week' as const, frequencyQuantity: 3, intervalWeeks: 1, days: [], isGeneral: false, isFlexible: true, dueTime: '' }
    const { tree, renders, press } = await mount(<OnboardingCreateHabit title="Walk" emoji="" schedule={schedule} proposed correcting={false} canSaveRepeatWeeks atLimit={false} allowance={5}
      onCorrect={vi.fn()} onToggleDay={vi.fn()} onTimeChange={vi.fn()} onModeChange={vi.fn()} onFrequencyUnitChange={vi.fn()} onQuantityChange={vi.fn()} onIntervalWeeksChange={vi.fn()} />)
    const before = renders()
    await press('onPressIn')
    expect(faces(tree.root).map(scaleOf)).toEqual([0.96])
    await press('onPressOut')
    expect(renders() - before).toBe(0)
    expect(faces(tree.root).map(scaleOf)).toEqual([1])
  })

  it('lights the Today Orbit line overlay on press with no React render and keeps a disabled line unlit', async () => {
    const litFills = (root: Host) => byTestId(root, 'today-astra-slot')
      .findAll((node) => node.type === View && node.props.pointerEvents === 'none')
      .map((node) => styleOf(node).backgroundColor)
      .filter((color) => Boolean(color && color !== 'transparent'))
    const { tree, renders, press } = await mount(<TodayAstraLine text="Check in" destination="Open conversation" onPress={vi.fn()} />)
    expect(litFills(tree.root)).toEqual([])
    const before = renders()
    await press('onPressIn')
    expect(litFills(tree.root)).toEqual([tokens.bgHoverOpaque])
    await press('onPressOut')
    expect(litFills(tree.root)).toEqual([])
    expect(renders() - before).toBe(0)

    const disabled = await mount(<TodayAstraLine text="Loading" destination="Loading" disabled loading />)
    const disabledBefore = disabled.renders()
    await act(() => { (byTestId(disabled.tree.root, 'today-astra-slot').props.onPressIn as (() => void) | undefined)?.() })
    expect(litFills(disabled.tree.root)).toEqual([])
    expect(disabled.renders() - disabledBefore).toBe(0)
  })
})
