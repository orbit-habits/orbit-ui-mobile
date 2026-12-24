import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SelectionTray } from '@/components/habits/selection-tray'
import { MAX_BULK_OPERATION_SIZE } from '@orbit/shared/api'
import { createTokensV2 } from '@/lib/theme'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key) }),
}))

const LABELS = { logLabel: 'Log selected', skipLabel: 'Skip selected', moveLabel: 'Move selected', deleteLabel: 'Delete selected' }
type Props = React.ComponentProps<typeof SelectionTray>
type Tree = ReturnType<typeof TestRenderer.create>

function handlers() { return { onLog: vi.fn(), onSkip: vi.fn(), onMove: vi.fn(), onDelete: vi.fn() } }
let tree: Tree | undefined
function render(props: Partial<Props> = {}) {
  const calls = handlers()
  void TestRenderer.act(() => { tree = TestRenderer.create(<SelectionTray count={2} {...LABELS} {...calls} {...props} />) })
  return { tree: tree!, calls }
}
const action = (current: Tree, label: string) => current.root.findAll((node) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]
const visibleText = (current: Tree) => JSON.stringify((current as unknown as { toJSON: () => never }).toJSON())

beforeEach(() => { __setWindowDimensions({ width: 360, height: 640, scale: 2, fontScale: 1 }) })
afterEach(() => { void TestRenderer.act(() => tree?.unmount()); tree = undefined; __resetTestHostConfig() })

describe('SelectionTray', () => {
  it('offers Log, Move, Skip and Delete, and each press reaches its handler once', () => {
    const { tree: current, calls } = render()
    for (const [label, handler] of [[LABELS.logLabel, calls.onLog], [LABELS.moveLabel, calls.onMove], [LABELS.skipLabel, calls.onSkip], [LABELS.deleteLabel, calls.onDelete]] as const) {
      void TestRenderer.act(() => { (action(current, label)!.props.onPress as () => void)() })
      expect(handler).toHaveBeenCalledTimes(1)
    }
  })

  it('disables all four actions at zero selection and sends no press', () => {
    const { tree: current, calls } = render({ count: 0 })
    for (const label of Object.values(LABELS)) {
      expect(action(current, label)!.props.accessibilityState).toEqual({ disabled: true })
      void TestRenderer.act(() => { if (!action(current, label)!.props.disabled) (action(current, label)!.props.onPress as () => void)() })
    }
    expect(Object.values(calls).every((handler) => handler.mock.calls.length === 0)).toBe(true)
  })

  it('omits Skip when no selected habit can be skipped, such as an all-General selection', () => {
    const { tree: current } = render({ count: 3, skippableCount: 0 })
    expect(action(current, LABELS.skipLabel)).toBeUndefined()
    expect(action(current, LABELS.logLabel)).toBeDefined()
  })

  it('says how many of a mixed selection Skip reaches', () => {
    const { tree: current } = render({ count: 3, skippableCount: 2 })
    expect(visibleText(current)).toContain('habits.bulkBar.skipEligible{\\"count\\":2}')
    expect(action(current, LABELS.skipLabel)!.props.accessibilityState).toEqual({ disabled: false })
  })

  it('keeps Move enabled and disables Log and Skip when the selected day is read only, with the reason as the hint', () => {
    const { tree: current } = render({ completionReadOnly: true, completionReason: 'Past days cannot change.' })
    expect(action(current, LABELS.moveLabel)!.props.accessibilityState).toEqual({ disabled: false })
    for (const label of [LABELS.logLabel, LABELS.skipLabel]) {
      expect(action(current, label)!.props.accessibilityState).toEqual({ disabled: true })
      expect(action(current, label)!.props.accessibilityHint).toBe('Past days cannot change.')
    }
  })

  it('disables Move above the bulk limit and says the limit in words, not only in the hint', () => {
    const { tree: current } = render({ count: MAX_BULK_OPERATION_SIZE + 1 })
    const message = `habits.bulkBar.moveLimit{"limit":${MAX_BULK_OPERATION_SIZE}}`
    expect(action(current, LABELS.moveLabel)!.props.accessibilityState).toEqual({ disabled: true })
    expect(action(current, LABELS.moveLabel)!.props.accessibilityHint).toBe(message)
    expect(visibleText(current)).toContain(message.replace(/"/g, '\\"'))
  })

  it('paints Delete in the danger color and the other actions in the plain text color', () => {
    const { tree: current } = render()
    const colorOf = (label: string) => JSON.stringify(action(current, label)!.findAll((node) => String(node.type) === 'Text').map((node) => node.props.style))
    const tokens = createTokensV2('purple', 'dark')
    expect(colorOf(LABELS.deleteLabel)).toContain(tokens.statusBadText)
    expect(colorOf(LABELS.logLabel)).not.toContain(tokens.statusBadText)
  })

  it.each([{ width: 360, height: 640, fontScale: 1 }, { width: 360, height: 640, fontScale: 2 }, { width: 320, height: 568, fontScale: 1.3 }])('keeps each control visible, 44 points, inside the margin and apart at $width by $height with text at $fontScale', ({ width, height, fontScale }) => {
    __setWindowDimensions({ width, height, scale: 2, fontScale })
    const { tree: current } = render({ count: 3, skippableCount: 2 })
    const boxes = controlBoxes((current as unknown as { toJSON: () => never }).toJSON(), width)
    expect(boxes.map((box) => box.name)).toEqual(expect.arrayContaining(Object.values(LABELS)))
    expect(controlProblems(boxes, { width, top: 0, bottom: height })).toEqual([])
  })
})
