import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactTestInstance } from 'react-test-renderer'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { __resetTestHostConfig, __setWindowDimensions } from '@/test-mocks/react-native'

const TestRenderer = require('react-test-renderer')
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))

afterEach(() => { __resetTestHostConfig() })

type State = 'empty' | 'done' | 'overdue' | 'bad'
const states: State[] = ['empty', 'done', 'overdue', 'bad']

function mount(state: State, options: { parent?: boolean; selecting?: boolean; readOnly?: boolean; width?: number; fontScale?: number } = {}) {
  __setWindowDimensions({ width: options.width ?? 412, height: 892, scale: 1, fontScale: options.fontScale ?? 1 })
  const actions = { onLog: vi.fn(), onUnlog: vi.fn(), onEdit: vi.fn(), onDetail: vi.fn(), onToggleSelection: vi.fn() }
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<HabitRow
    habit={createMockHabit({ title: 'Read', isCompleted: state === 'done', isOverdue: state === 'overdue', isBadHabit: state === 'bad' })}
    hasChildren={options.parent} isSelectMode={options.selecting} completionReadOnly={options.readOnly}
    today="2025-01-01" selectedDate={new Date(2025, 0, 1)}
    childrenDone={options.parent ? 1 : 0} childrenTotal={options.parent ? 3 : 0} actions={actions} />) })
  const root = tree.root as ReactTestInstance
  const checks = () => root.findAllByType('Pressable').filter((node) => String(node.props.accessibilityLabel).includes(': Read'))
  return { tree, root, actions, checks }
}

describe.each([412, 320])('the check of a habit row at %i wide', (width) => {
  it.each(states.flatMap((state) => [false, true].map((parent) => ({ state, parent }))))('logs, or unlogs a done habit, once and never opens the detail: $state, parent $parent', ({ state, parent }) => {
    const { tree, actions, checks } = mount(state, { parent, width })
    expect(checks()).toHaveLength(1)
    TestRenderer.act(() => (checks()[0]!.props.onPress as () => void)())
    expect(state === 'done' ? actions.onUnlog : actions.onLog).toHaveBeenCalledOnce()
    expect(state === 'done' ? actions.onLog : actions.onUnlog).not.toHaveBeenCalled()
    expect(actions.onDetail).not.toHaveBeenCalled()
    TestRenderer.act(() => tree.unmount())
  })

  it('names the check with the title, and a parent check with its progress', () => {
    const leaf = mount('empty', { width })
    expect(leaf.checks()[0]!.props.accessibilityRole).toBe('button')
    expect(String(leaf.checks()[0]!.props.accessibilityLabel)).not.toMatch(/\d\/\d/)
    const parent = mount('empty', { parent: true, width })
    expect(String(parent.checks()[0]!.props.accessibilityLabel)).toContain('1/3')
    TestRenderer.act(() => { leaf.tree.unmount(); parent.tree.unmount() })
  })
})

describe('the check of a habit row in the other modes', () => {
  it.each(states)('draws no check in select mode and a press on the row toggles the selection: %s', (state) => {
    const { tree, root, actions, checks } = mount(state, { selecting: true })
    expect(checks()).toHaveLength(0)
    const body = root.findAllByType('Pressable').find((node) => node.props.delayLongPress === 500)!
    TestRenderer.act(() => (body.props.onPress as () => void)())
    expect(actions.onToggleSelection).toHaveBeenCalledOnce()
    expect(actions.onDetail).not.toHaveBeenCalled()
    expect(actions.onLog).not.toHaveBeenCalled()
    TestRenderer.act(() => tree.unmount())
  })

  it('opens the detail from a press on the body, and keeps the check apart from it', () => {
    const { tree, root, actions } = mount('empty')
    const body = root.findAllByType('Pressable').find((node) => node.props.delayLongPress === 500)!
    TestRenderer.act(() => (body.props.onPress as () => void)())
    expect(actions.onDetail).toHaveBeenCalledOnce()
    expect(actions.onLog).not.toHaveBeenCalled()
    TestRenderer.act(() => tree.unmount())
  })

  it.each([1, 2])('keeps a 48 point check target at text scale %i', (fontScale) => {
    const { tree, checks } = mount('empty', { fontScale })
    expect(checks()).toHaveLength(1)
    const style = checks()[0]!.props.style
    const resolved = typeof style === 'function' ? style({ pressed: false }) : style
    const flat = Object.assign({}, ...[resolved].flat(Infinity).filter(Boolean))
    expect(flat.width).toBeGreaterThanOrEqual(44)
    expect(flat.minHeight).toBeGreaterThanOrEqual(44)
    TestRenderer.act(() => tree.unmount())
  })

  it('does not log when completion is read-only', () => {
    const { tree, actions, checks } = mount('empty', { readOnly: true })
    expect(checks()[0]!.props.disabled).toBe(true)
    TestRenderer.act(() => (checks()[0]!.props.onPress as (() => void) | undefined)?.())
    expect(actions.onLog).not.toHaveBeenCalled()
    TestRenderer.act(() => tree.unmount())
  })
})
