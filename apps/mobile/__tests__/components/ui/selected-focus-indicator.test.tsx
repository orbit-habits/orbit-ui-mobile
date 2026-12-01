import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { addDays, format } from 'date-fns'
import { describe, expect, it, vi } from 'vitest'
import { Chip } from '@/components/ui/chip'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { RadioRow } from '@/components/ui/select-check'
import { makeHabitDetailScopedChild } from '@orbit/shared/test-support/habit-detail-fixtures'
import { buildHabitUnderstandingLabels, formatLocaleDate, HOURS_24, MINUTES, padTimePart } from '@orbit/shared/utils'
import { TimeField } from '@/components/ui/time-field'
import { DateField } from '@/components/ui/date-field'
import { GoalTypeSelector } from '@/components/habits/create-goal-from-habit/goal-type-selector'
import { createStyles as createGoalStyles } from '@/components/habits/create-goal-from-habit/styles'
import { HabitUnderstanding } from '@/components/habits/habit-form-fields/habit-understanding'
import { HabitEmojiSelector } from '@/components/habits/habit-form-fields/habit-emoji-selector'
import { createStyles } from '@/components/habits/habit-form-fields/styles'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { createTokensV2, tintFromPrimary } from '@/lib/theme'
import { controlStyle, pressableStyle } from '@/__tests__/support/press-feedback'

vi.unmock('@/components/ui/date-field')

vi.mock('@/components/habits/habit-form-fields/reminder-section', () => ({ ReminderSection: () => null }))
vi.mock('@/components/habits/habit-form-fields/scheduled-reminder-section', () => ({ ScheduledReminderSection: () => null }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { uses24HourClock: true, weekStartDay: 1 } }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn() }) }))

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

const TestRenderer = require('react-test-renderer')
const tokens = createTokensV2('orange', 'dark')

function ringCount(host: { props: { style: unknown }; findAllByType: (type: string) => { props: { style: unknown } }[] }) {
  return [...new Set([host, ...host.findAllByType('View')])].reduce((count, node) => {
    const style = StyleSheet.flatten(typeof node.props.style === 'function' ? node.props.style({ pressed: false }) : node.props.style)
    return count + (style?.outlineWidth > 0 ? 1 : 0) + (style?.borderWidth > 0 && [tokens.primary, tintFromPrimary(tokens, 0.45)].includes(style.borderColor) ? 1 : 0)
  }, 0)
}

function expectFocused(control: Parameters<typeof ringCount>[0], selected: boolean) {
  expect(ringCount(control)).toBe(selected ? 2 : 1)
  if (!selected) return
  const ring = (control as unknown as { findAllByProps: (props: object) => { props: { style: StyleProp<ViewStyle> } }[] }).findAllByProps({ testID: 'selection-ring' })[0]!
  expect(StyleSheet.flatten(ring.props.style).top, 'the selection ring sits inside the focus ring').toBeGreaterThanOrEqual(2)
}

describe('a focused selected control keeps its selection ring inside the focus ring', () => {
  for (const selected of [false, true]) {
    for (const variant of ['default', 'period'] as const) {
      it(`Chip ${variant}, selected ${selected}`, () => {
        verify(<Chip active={selected} variant={variant} onPress={vi.fn()}>Chip</Chip>, selected)
      })
    }
    for (const fullWidth of [false, true]) {
      it(`SegmentedControl fullWidth ${fullWidth}, selected ${selected}`, () => {
        verify(<SegmentedControl label="View" fullWidth={fullWidth} value={selected ? 'one' : 'two'} options={[{ value: 'one', label: 'One' }, { value: 'two', label: 'Two' }]} onChange={vi.fn()} />, selected)
      })
    }
    it(`RadioRow selected ${selected}`, () => {
      verify(<RadioRow label="Radio" selected={selected} onSelect={vi.fn()} />, selected)
    })
  }
  it.each([false, true])('track uses a padded borderless well, fullWidth %s', (fullWidth) => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<SegmentedControl label="View" fullWidth={fullWidth} value="one" options={[{ value: 'one', label: 'One' }, { value: 'two', label: 'Two' }]} onChange={vi.fn()} />) })
    const group = tree!.root.findByProps({ accessibilityRole: 'radiogroup' })
    expect(StyleSheet.flatten(group.props.style)).toMatchObject({ paddingHorizontal: 0, paddingVertical: 4, gap: 8, borderRadius: 12, backgroundColor: tokens.bgWell })
    expect(StyleSheet.flatten(group.props.style).borderWidth ?? 0).toBe(0)
    for (const option of tree!.root.findAllByType('Pressable')) {
      expect(controlStyle(option).paddingHorizontal).toBeGreaterThanOrEqual(8)
    }
    TestRenderer.act(() => tree!.unmount())
  })
})

function verify(element: React.ReactNode, selected: boolean) {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  const host = () => tree!.root.findAllByType('Pressable')[0]
  expect(ringCount(host())).toBe(selected ? 1 : 0)
  const target = {}
  const event = { target, currentTarget: target }
  TestRenderer.act(() => host().props.onFocus?.(event))
  expectFocused(host(), selected)
  TestRenderer.act(() => host().props.onBlur?.(event))
  expect(ringCount(host())).toBe(selected ? 1 : 0)
  TestRenderer.act(() => tree!.unmount())
}

function verifyAllChoices(tree: ReturnType<typeof TestRenderer.create>, { stableChoices = false } = {}) {
  const findChoices = () => tree.root.findAllByType('Pressable').filter((node: { props: { accessibilityState?: { selected?: boolean; checked?: boolean } } }) => {
    const state = node.props.accessibilityState
    return state?.selected !== undefined || state?.checked !== undefined
  })
  const initialChoices = findChoices()
  const choices = stableChoices ? () => initialChoices : findChoices
  expect(choices().length).toBeGreaterThan(1)
  for (let index = 0; index < choices().length; index += 1) {
    let choice = choices()[index]
    const selected = Boolean(choice.props.accessibilityState.selected || choice.props.accessibilityState.checked)
    expect(ringCount(choice)).toBe(selected ? 1 : 0)
    const target = {}
    const event = { target, currentTarget: target }
    TestRenderer.act(() => choice.props.onFocus?.(event))
    choice = choices()[index]
    expectFocused(choice, Boolean(choice.props.accessibilityState.selected || choice.props.accessibilityState.checked))
    TestRenderer.act(() => choice.props.onBlur?.(event))
    choice = choices()[index]
    const settledSelected = Boolean(choice.props.accessibilityState.selected || choice.props.accessibilityState.checked)
    expect(ringCount(choice)).toBe(settledSelected ? 1 : 0)
  }
}

it.each([
  ...HOURS_24.map((hour) => ['common.hours', padTimePart(hour), hour === 9] as const),
  ...MINUTES.map((minute) => ['common.minutes', padTimePart(minute), minute === 0] as const),
])('TimeField %s option %s keeps its selection ring under focus, selected %s', (columnLabel, optionLabel, selected) => {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<TimeField label="Time" value="09:00" hourCycle="h23" onChange={vi.fn()} />) })
  TestRenderer.act(() => tree!.root.findAllByType('Pressable')[0].props.onPress())
  const choice = () => tree!.root.findAllByType('View')
    .find((node: { props: { accessibilityRole?: string; accessibilityLabel?: string } }) => node.props.accessibilityRole === 'radiogroup' && node.props.accessibilityLabel === columnLabel)
    .findAllByType('Pressable')
    .find((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === optionLabel)
  expect(ringCount(choice())).toBe(selected ? 1 : 0)
  const target = {}
  const event = { target, currentTarget: target }
  TestRenderer.act(() => choice().props.onFocus(event))
  expectFocused(choice(), choice().props.accessibilityState.checked)
  TestRenderer.act(() => choice().props.onBlur(event))
  expect(ringCount(choice())).toBe(choice().props.accessibilityState.checked ? 1 : 0)
  TestRenderer.act(() => tree!.unmount())
})

it.each([false, true])('emoji options and category chips keep their selection ring under focus, category selected %s', (selectCategory) => {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<HabitEmojiSelector selectedEmoji="😀" tokens={tokens} styles={createStyles(tokens)} onSelect={vi.fn()} />) })
  TestRenderer.act(() => tree!.root.findAllByType('Pressable')[0].props.onPress())
  if (selectCategory) {
    const category = tree!.root.findAllByType('Pressable').find((node: { props: { accessibilityState?: { selected?: boolean } }; findAllByType: (type: string) => unknown[] }) => node.props.accessibilityState?.selected === false && node.findAllByType('Text').length === 1)
    TestRenderer.act(() => category.props.onPress())
  }
  verifyAllChoices(tree, { stableChoices: true })
  TestRenderer.act(() => tree!.unmount())
})

it('theme action keeps one focus perimeter and a neutral press fill', () => {
  verify(<ThemeToggle />, false)
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<ThemeToggle />) })
  const button = tree!.root.findAllByType('Pressable')[0]
  expect(pressableStyle(button, true).backgroundColor).toBe(tokens.bgHover)
  expect(ringCount(button)).toBe(0)
  TestRenderer.act(() => tree!.unmount())
})

it.each(['empty', 'today', 'tomorrow'] as const)('DateField day focus replaces the today perimeter, value %s', (value) => {
  const today = new Date()
  const tomorrow = addDays(today, 1)
  const selectedDate = value === 'empty' ? '' : format(value === 'today' ? today : tomorrow, 'yyyy-MM-dd')
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<DateField value={selectedDate} onChange={vi.fn()} />) })
  TestRenderer.act(() => tree!.root.findAllByType('Pressable')[0].props.onPress())
  for (const day of [today, tomorrow]) {
    const label = formatLocaleDate(day, 'en', { month: 'long', day: 'numeric', year: 'numeric' })
    const control = () => tree!.root.findAllByType('Pressable').find((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === label)
    const restingRings = day === today && value !== 'today' ? 1 : 0
    expect(ringCount(control())).toBe(restingRings)
    const target = {}
    const event = { target, currentTarget: target }
    TestRenderer.act(() => control().props.onFocus?.(event))
    expect(ringCount(control())).toBe(1)
    expect([control(), ...control().findAllByType('View')].filter((node: { props: { style: StyleProp<ViewStyle> } }) => StyleSheet.flatten(node.props.style).outlineWidth === 2)).toHaveLength(1)
    TestRenderer.act(() => control().props.onBlur?.(event))
    expect(ringCount(control())).toBe(restingRings)
  }
  TestRenderer.act(() => tree!.unmount())
})

it('habit form day pills keep their selection ring under focus', () => {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<HabitUnderstanding value="Read" emoji="" days={['Monday']} dayOptions={[{ value: 'Monday', label: 'Mon', accessibleLabel: 'Monday' }, { value: 'Tuesday', label: 'Tue', accessibleLabel: 'Tuesday' }]} quantity={1} mode="fixed" sentence={null} consumed={[]} labels={buildHabitUnderstandingLabels((key) => key)} onValueChange={vi.fn()} onEmojiSelect={vi.fn()} onToggleDay={vi.fn()} onQuantityChange={vi.fn()} />) })
  verifyAllChoices(tree)
  TestRenderer.act(() => tree!.unmount())
})

it.each([false, true])('disabled RadioRow retains its selection perimeter, selected %s', (selected) => {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<RadioRow label="Radio" selected={selected} disabled reason="Sending" />) })
  const row = tree!.root.findAllByType('View').find((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'radio')
  expect(ringCount(row)).toBe(selected ? 1 : 0)
  TestRenderer.act(() => tree!.unmount())
})

it.each(['Standard', 'Streak'] as const)('goal type choices keep their selection ring under focus, selected %s', (goalType) => {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<GoalTypeSelector styles={createGoalStyles(tokens)} goalType={goalType} onTypeChange={vi.fn()} />) })
  verifyAllChoices(tree)
  TestRenderer.act(() => tree!.unmount())
})
