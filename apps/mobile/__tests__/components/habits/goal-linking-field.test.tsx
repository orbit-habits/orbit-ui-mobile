import { measureClampedPersonalText, expandedTextControls, pressTextControl, expectPersonalTextLayout } from '@/__tests__/support/personal-text'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { FlatList, StyleSheet } from 'react-native'
import { GoalLinkingField } from '@/components/habits/goal-linking-field'
import { createMockGoal } from '@orbit/shared/__tests__/factories'

const TestRenderer = require('react-test-renderer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let queryGoals: Record<string, unknown>[] = []

vi.mock('@/components/goals/create-goal-sheet', () => ({
  CreateGoalSheet: 'CreateGoalSheet',
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: { name: string }) => key === 'common.showFullText' ? `${key}:${JSON.stringify(values)}` : key }),
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: queryGoals }),
}))
vi.mock('@/components/ui/sheet', async () =>
  await import('@/__tests__/support/sheet-double'))
vi.mock('@/components/ui/list-row', () => ({
  ListRow: (props: Record<string, unknown>) => React.createElement('ListRow', props),
}))
vi.mock('@/components/ui/bottom-sheet-app-text-input', () => ({
  BottomSheetAppTextInput: 'BottomSheetAppTextInput',
}))
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'default', currentTheme: 'light' }),
}))
vi.mock('@/lib/theme', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/theme')>()),
  createTokensV2: () => new Proxy({}, { get: () => '#000000' }),
}))
function createGoalButton(root: { findAll: (predicate: (node: { props: Record<string, unknown>; findAll: (childPredicate: (child: { type: unknown; props: Record<string, unknown> }) => boolean) => unknown[] }) => boolean) => { props: { onPress: () => void } }[] }, label = 'habits.form.createGoal') {
  return root.findAll((node) =>
    node.props.accessibilityRole === 'button' &&
    node.props.accessibilityLabel === label,
  )[0]!
}

describe.each(['Today', 'habit detail'])('GoalLinkingField lifecycle from %s', () => {
  beforeEach(() => {
    queryGoals = []
  })

  it('opens goal creation inside the habit surface and returns to the picker', async () => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => {
      tree = TestRenderer.create(
        <GoalLinkingField selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={vi.fn()} />,
      )
    })

    await TestRenderer.act(() => {
      (tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'ListRow')[0]!.props.onClick as () => void)()
    })
    await TestRenderer.act(() => {
      createGoalButton(tree.root).props.onPress()
    })

    expect(tree.root.findAllByType('Sheet')).toHaveLength(0)
    expect(tree.root.findByType('CreateGoalSheet').props.open).toBe(true)

    await TestRenderer.act(() => {
      tree.root.findByType('CreateGoalSheet').props.onClose()
    })
    await TestRenderer.act(() => {
      (tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'ListRow')[0]!.props.onClick as () => void)()
    })
    expect(tree.root.findAllByType('Sheet')).toHaveLength(1)
  })
})

it.each([undefined, 'habit-reading'])('creates from a populated picker with habit context %s and selects the created goal', async (habitId) => {
  queryGoals = [createMockGoal({ id: 'existing-goal', title: 'Existing goal' })]
  const onToggleGoal = vi.fn()
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = TestRenderer.create(<GoalLinkingField habitId={habitId} selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={onToggleGoal} onGoalCreated={onToggleGoal} />) })
  await TestRenderer.act(() => tree.root.findByType('ListRow').props.onClick())
  await TestRenderer.act(() => createGoalButton(tree.root, 'goals.create').props.onPress())
  const creator = tree.root.findByType('CreateGoalSheet')
  expect(creator.props.initialHabitIds).toEqual(habitId ? [habitId] : [])
  await TestRenderer.act(() => { creator.props.onCreated?.('created-goal', habitId ? [habitId] : []); creator.props.onClose() })
  expect(onToggleGoal).toHaveBeenCalledWith('created-goal')
  await TestRenderer.act(() => tree.unmount())
})

it('does not select the created goal when the starting habit was deselected', async () => {
  queryGoals = []
  const onGoalCreated = vi.fn()
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = TestRenderer.create(<GoalLinkingField habitId="habit-reading" selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={vi.fn()} onGoalCreated={onGoalCreated} />) })
  await TestRenderer.act(() => tree.root.findByType('ListRow').props.onClick())
  await TestRenderer.act(() => createGoalButton(tree.root).props.onPress())
  await TestRenderer.act(() => tree.root.findByType('CreateGoalSheet').props.onCreated('created-goal', []))
  expect(onGoalCreated).not.toHaveBeenCalled()
  await TestRenderer.act(() => tree.unmount())
})

it('selects a goal below the first viewport while the search keyboard is open', async () => {
  const onToggleGoal = vi.fn()
  queryGoals = Array.from({ length: 25 }, (_, index) => ({
    id: `goal-${index}`,
    title: `Goal ${index}`,
    status: 'Active',
    progressPercentage: index,
  }))
  let tree: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => {
    tree = TestRenderer.create(
      <GoalLinkingField selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={onToggleGoal} />,
    )
  })
  await TestRenderer.act(() => {
    (tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'ListRow')[0]!.props.onClick as () => void)()
  })

  expect(StyleSheet.flatten(tree.root.findByType('BottomSheetAppTextInput').props.style)).toEqual({ marginBottom: 8 })
  const list = tree.root.findByType(FlatList)
  expect(list.props.nestedScrollEnabled).toBe(true)
  expect(list.props.keyboardShouldPersistTaps).toBe('handled')

  let row: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => {
    row = TestRenderer.create(list.props.renderItem({ item: queryGoals[20], index: 20 }))
  })
  await TestRenderer.act(() => {
    row.root.findAll((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && node.props.accessibilityRole === 'button')[0]!.props.onPress()
  })
  expect(onToggleGoal).toHaveBeenCalledWith('goal-20')

})

  it.each(['UnbrokenToken' .repeat(24), 'Read extraordinarilyLongWord daily before breakfast with the people in my neighborhood'])('discloses typed text without changing selection for %s', async (name) => {
    const onToggle = vi.fn()
    queryGoals = [{ id: 'long-goal', title: name, status: 'Active', progressPercentage: 20 }]
    const element = <GoalLinkingField selectedGoalIds={['long-goal']} atGoalLimit={false} onToggleGoal={onToggle} />
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(() => { tree = TestRenderer.create(element) })
    await measureClampedPersonalText(tree.root, name)
    const disclosure = expandedTextControls(tree.root, name, false)[0]!
    expect(disclosure).toBeDefined()
    await expectPersonalTextLayout(tree.root, name, 1)
    await TestRenderer.act(() => pressTextControl(disclosure))
    expect(expandedTextControls(tree.root, name, true)).toHaveLength(1)
    expect(tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'ScrollView' && node.props.horizontal === true).length).toBeGreaterThan(0)
    expect(onToggle).not.toHaveBeenCalled()
    await TestRenderer.act(() => pressTextControl(expandedTextControls(tree.root, name, true)[0]!))
    await TestRenderer.act(() => (tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'ListRow')[0]!.props.onClick as () => void)())
    const row = tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === name && (node.props.accessibilityState as { selected?: boolean } | undefined)?.selected === true)[0]!
    expect(row).toBeDefined()
    await measureClampedPersonalText(tree.root, name)
    await expectPersonalTextLayout(row, name)
    const rowDisclosure = expandedTextControls(tree.root, `common.showFullText:${JSON.stringify({ name })}`, false)
    expect(rowDisclosure).toHaveLength(1)
    await TestRenderer.act(() => pressTextControl(rowDisclosure[0]!))
    expect(onToggle).not.toHaveBeenCalled()
    await TestRenderer.act(() => pressTextControl(rowDisclosure[0]!))
    await TestRenderer.act(() => pressTextControl(row))
    expect(onToggle).toHaveBeenCalledWith('long-goal')
    await TestRenderer.act(() => tree.update(<></>))
  })

it('hides the selected goal check mark from screen readers and keeps an unselected goal percent exposed', async () => {
  queryGoals = [createMockGoal({ id: 'chosen', title: 'Chosen goal', progressPercentage: 40 }), createMockGoal({ id: 'open', title: 'Open goal', progressPercentage: 25 })]
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = TestRenderer.create(<GoalLinkingField selectedGoalIds={['chosen']} atGoalLimit={false} onToggleGoal={vi.fn()} />) })
  await TestRenderer.act(() => tree.root.findByType('ListRow').props.onClick())
  const hiddenFromReaders = (text: string) => {
    const value = tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'Text' && node.props.children === text)[0]!
    let hidden = false
    for (let node = value.parent; node; node = node.parent) hidden ||= node.props.importantForAccessibility === 'no-hide-descendants' && node.props.accessibilityElementsHidden === true
    return hidden
  }
  expect(hiddenFromReaders('✓')).toBe(true)
  expect(hiddenFromReaders('25%')).toBe(false)
  await TestRenderer.act(() => tree.unmount())
})
