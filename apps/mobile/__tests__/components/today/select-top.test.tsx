import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SelectTop } from '@/components/today/select-top'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'
import en from '@orbit/shared/i18n/en.json'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => {
    const leaf = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en)
    return typeof leaf === 'string' ? leaf.replace(/\{n, plural, one \{# selected\} other \{# selected\}\}/, `${String(values?.n)} selected`) : key
  } }),
}))

type Tree = ReturnType<typeof TestRenderer.create>
let tree: Tree | undefined
function render(props: Partial<React.ComponentProps<typeof SelectTop>> = {}) {
  const calls = { onClose: vi.fn(), onSelectAll: vi.fn(), onDeselectAll: vi.fn() }
  void TestRenderer.act(() => { tree = TestRenderer.create(<SelectTop count={2} allSelected={false} {...calls} {...props} />) })
  return { tree: tree!, calls }
}
const control = (current: Tree, label: string) => current.root.findAll((node) => typeof node.props.onPress === 'function' && (node.props.accessibilityLabel === label || node.findAll((child) => String(child.type) === 'Text' && child.props.children === label).length > 0)).at(-1)!
const press = (node: { props: Record<string, unknown> }) => void TestRenderer.act(() => { (node.props.onPress as () => void)() })

beforeEach(() => { __setWindowDimensions({ width: 360, height: 640, scale: 2, fontScale: 1 }) })
afterEach(() => { void TestRenderer.act(() => tree?.unmount()); tree = undefined; __resetTestHostConfig() })

describe('SelectTop', () => {
  it('names the cancel control, states the count as a header, and offers Select all', () => {
    const { tree: current } = render({ count: 3 })
    expect(control(current, en.common.cancel)).toBeDefined()
    expect(current.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'header' && node.props.children === '3 selected')).toHaveLength(1)
    expect(control(current, en.common.selectAll)).toBeDefined()
  })

  it('cancels, selects all and, once all are selected, deselects all', () => {
    const { tree: current, calls } = render()
    press(control(current, en.common.cancel))
    press(control(current, en.common.selectAll))
    expect(calls.onClose).toHaveBeenCalledTimes(1)
    expect(calls.onSelectAll).toHaveBeenCalledTimes(1)
    void TestRenderer.act(() => current.update(<SelectTop count={5} allSelected {...calls} />))
    press(control(current, en.common.deselectAll))
    expect(calls.onDeselectAll).toHaveBeenCalledTimes(1)
    expect(calls.onSelectAll).toHaveBeenCalledTimes(1)
  })

  it.each([{ width: 360, fontScale: 1 }, { width: 360, fontScale: 2 }, { width: 320, fontScale: 1.3 }])('keeps each control visible, 44 points, inside the margin and apart at $width with text at $fontScale', ({ width, fontScale }) => {
    __setWindowDimensions({ width, height: 640, scale: 2, fontScale })
    const { tree: current } = render({ count: 12, allSelected: true })
    expect(controlProblems(controlBoxes((current as unknown as { toJSON: () => never }).toJSON(), width), { width, top: 0, bottom: 640 })).toEqual([])
  })
})
