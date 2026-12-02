import type { ReactElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { RadioGroup } from '@/components/ui/radio-group'
import { RadioRow } from '@/components/ui/select-check'
import { PickerRow } from '@/components/ui/picker-row'
import { DateField } from '@/components/ui/date-field'
import { YearPicker } from '@/components/ui/year-picker'
import { Select } from '@/components/ui/select'
import { TimeField } from '@/components/ui/time-field'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { Chip } from '@/components/ui/chip'
import { StatusDot } from '@/components/ui/status-dot'
import { createTokensV2 } from '@/lib/theme'
import { controlStyle, pressFace } from '@/__tests__/support/press-feedback'
import { withTimingCalls } from '@/test-mocks/react-native-reanimated'

const motionOverride = vi.hoisted(() => ({ pressDuration: 151, enter: [0.11, 0.22, 0.33, 0.44] as const, pressScale: 0.91, reducedMotion: false }))

vi.mock('@orbit/shared/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/theme')>()
  return {
    ...actual,
    motionDurations: { ...actual.motionDurations, press: motionOverride.pressDuration },
    motionEasings: { ...actual.motionEasings, enter: motionOverride.enter },
    orbitalMotion: { ...actual.orbitalMotion, press: { ...actual.orbitalMotion.press, scale: motionOverride.pressScale } },
  }
})
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => motionOverride.reducedMotion }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { weekStartDay: 0 } }) }))
vi.unmock('@/components/ui/date-field')


async function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  await act(() => { tree = create(element) })
  return tree
}

function pressTarget(tree: ReactTestRenderer, role: string, label?: string) {
  return tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === role && (label === undefined || node.props.accessibilityLabel === label))[0]!
}

async function openDatePicker(tree: ReactTestRenderer) {
  await act(() => (pressTarget(tree, 'button', 'common.selectedDate').props.onPress as () => void)())
}

function scaleLayer(target: ReactTestInstance) {
  const face = pressFace(target)
  if (!face) throw new Error('no press scale face inside the press target')
  return StyleSheet.flatten(face.props.style as StyleProp<ViewStyle>)
}

async function pressIn(target: ReactTestInstance) {
  await act(() => (target.props.onPressIn as () => void)())
}

async function pressOut(target: ReactTestInstance) {
  await act(() => (target.props.onPressOut as () => void)())
}

const tokens = createTokensV2('orange', 'dark')
const CHECKLIST = [{ text: 'Read', isChecked: false }, { text: 'Write', isChecked: false }]

const pressTargets = [
  { name: 'RadioRow', render: (busy: boolean) => <RadioGroup accessibilityLabel="Frequency">{busy ? <RadioRow label="Daily" busy reason="Saving" onSelect={vi.fn()} /> : <RadioRow label="Daily" onSelect={vi.fn()} />}</RadioGroup>, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'radio')) },
  { name: 'PickerRow', render: (disabled: boolean) => <PickerRow name="Health" selected={false} disabled={disabled} onToggle={vi.fn()} value="" valueStyle={{}} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'Health')) },
  { name: 'DateField trigger', render: (disabled: boolean) => <DateField value="2025-06-15" disabled={disabled} onChange={vi.fn()} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'common.selectedDate')) },
  { name: 'DateField day', render: () => <DateField value="2025-06-15" onChange={vi.fn()} />, find: async (tree: ReactTestRenderer) => { await openDatePicker(tree); return pressTarget(tree, 'button', 'June 14, 2025') } },
  { name: 'YearPicker year', render: () => <YearPicker selectedYear={2025} onSelectYear={vi.fn()} tokens={tokens} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', '2024')) },
  { name: 'Select trigger', render: (disabled: boolean) => <Select label="Units" value="a" options={[{ value: 'a', label: 'Alpha' }]} disabled={disabled} onChange={vi.fn()} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'combobox')) },
  { name: 'TimeField picker button', render: (disabled: boolean) => <TimeField label="Start" value="14:30" disabled={disabled} onChange={vi.fn()} onClear={vi.fn()} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'Start: common.selectTime')) },
  { name: 'TimeField clear button', render: (disabled: boolean) => <TimeField label="Start" value="14:30" disabled={disabled} onChange={vi.fn()} onClear={vi.fn()} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'common.clear')) },
  { name: 'Chip', render: () => <Chip accessibilityLabel="Daily" onPress={vi.fn()}>Daily</Chip>, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'Daily')) },
  { name: 'HabitChecklist move', render: () => <HabitChecklist items={CHECKLIST} editable onItemsChange={vi.fn()} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'habits.form.moveChecklistItemDown')) },
  { name: 'HabitChecklist duplicate', render: () => <HabitChecklist items={CHECKLIST} editable onItemsChange={vi.fn()} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'habits.form.duplicateChecklistItem')) },
  { name: 'HabitChecklist remove', render: () => <HabitChecklist items={CHECKLIST} editable onItemsChange={vi.fn()} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'habits.form.removeChecklistItem')) },
  { name: 'HabitChecklist reset', render: () => <HabitChecklist items={[{ text: 'Read', isChecked: true }]} interactive onReset={vi.fn()} />, find: (tree: ReactTestRenderer) => Promise.resolve(pressTarget(tree, 'button', 'habits.form.resetChecklist')) },
] as const

describe.each(pressTargets)('$name press timing', ({ render, find }) => {
  afterEach(() => { motionOverride.reducedMotion = false })

  it('eases the face to the press scale token over the press duration on the enter curve and back, and keeps the target whole', async () => {
    const tree = await mount(render(false))
    try {
      const target = await find(tree)
      expect(scaleLayer(target)).toMatchObject({ transform: [{ scale: 1 }] })
      withTimingCalls.length = 0
      await pressIn(target)
      expect(scaleLayer(target)).toMatchObject({ transform: [{ scale: 0.91 }] })
      const timing = withTimingCalls.at(-1)?.config as { duration: number; easing: { bezier: number[] } }
      expect(timing.duration).toBe(151)
      expect(timing.easing.bezier).toEqual([0.11, 0.22, 0.33, 0.44])
      expect(StyleSheet.flatten(target.props.style as StyleProp<ViewStyle>).transform, 'the hit area and the focus ring stay whole').toBeUndefined()
      await pressOut(target)
      expect(scaleLayer(target)).toMatchObject({ transform: [{ scale: 1 }] })
    } finally { await act(() => tree.unmount()) }
  })

  it('keeps unit scale under reduced motion', async () => {
    motionOverride.reducedMotion = true
    const tree = await mount(render(false))
    try {
      const target = await find(tree)
      await pressIn(target)
      expect(scaleLayer(target)).toMatchObject({ transform: [{ scale: 1 }] })
    } finally { await act(() => tree.unmount()) }
  })

})

const blockableTargets = pressTargets.filter((target) => ['RadioRow', 'PickerRow', 'DateField trigger', 'Select trigger', 'TimeField picker button'].includes(target.name))

describe.each(blockableTargets)('$name blocked press', ({ render, find }) => {
  it('keeps a busy or disabled target at unit scale', async () => {
    const tree = await mount(render(true))
    try {
      const target = await find(tree)
      await pressIn(target)
      expect(scaleLayer(target).transform).toEqual([{ scale: 1 }])
    } finally { await act(() => tree.unmount()) }
  })
})

it('keeps the first checklist row move up control, which is disabled, at unit scale', async () => {
  const tree = await mount(<HabitChecklist items={CHECKLIST} editable onItemsChange={vi.fn()} />)
  try {
    const moveUp = pressTarget(tree, 'button', 'habits.form.moveChecklistItemUp')
    expect(moveUp.props.disabled).toBe(true)
    await pressIn(moveUp)
    expect(scaleLayer(moveUp).transform).toEqual([{ scale: 1 }])
  } finally { await act(() => tree.unmount()) }
})

describe('StatusDot press timing', () => {
  afterEach(() => { motionOverride.reducedMotion = false })

  const hostStyle = (target: ReactTestInstance) => controlStyle(target)

  it('eases the press scale over the press duration on the enter curve and back', async () => {
    const tree = await mount(<StatusDot state="empty" onToggle={vi.fn()} accessibilityLabel="Log habit" />)
    try {
      const target = pressTarget(tree, 'button', 'Log habit')
      expect(hostStyle(target)).toMatchObject({ transform: [{ scale: 1 }] })
      await pressIn(target)
      expect(hostStyle(pressTarget(tree, 'button', 'Log habit'))).toMatchObject({ transform: [{ scale: 0.91 }] })
      await pressOut(target)
      expect(hostStyle(pressTarget(tree, 'button', 'Log habit'))).toMatchObject({ transform: [{ scale: 1 }] })
    } finally { await act(() => tree.unmount()) }
  })

  it('keeps unit scale under reduced motion', async () => {
    motionOverride.reducedMotion = true
    const tree = await mount(<StatusDot state="empty" onToggle={vi.fn()} accessibilityLabel="Log habit" />)
    try {
      await pressIn(pressTarget(tree, 'button', 'Log habit'))
      expect(hostStyle(pressTarget(tree, 'button', 'Log habit'))).toMatchObject({ transform: [{ scale: 1 }] })
    } finally { await act(() => tree.unmount()) }
  })
})
