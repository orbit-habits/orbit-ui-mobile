import { describe, expect, it, vi } from 'vitest'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Yoga from 'yoga-layout'
import { SIZES } from '@/components/kit/sizes'
import { pressableStyle } from '@/__tests__/support/press-feedback'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }),
}))

const TestRenderer = require('react-test-renderer')

function ConditionalActions() {
  return <><PillButton variant="ghost">Cancel</PillButton><PillButton size="md">Save</PillButton></>
}

describe('ActionRow', () => {
  it('retains its geometry inside a column under another row', () => {
    let tree: any
    TestRenderer.act(() => { tree = TestRenderer.create(<ActionRow><View style={{ flexDirection: 'column' }}><ActionRow><ConditionalActions /></ActionRow></View></ActionRow>) })
    const rows = tree.root.findAll((node: any) => node.type === 'View' && node.props.testID === 'action-row')
    expect(rows).toHaveLength(2)
    expect(StyleSheet.flatten(rows[1].props.style)).toEqual(expect.objectContaining({ flexDirection: 'row', flexWrap: 'wrap', columnGap: SIZES.ways.column, rowGap: SIZES.ways.row }))
  })
  it('owns the start alignment, the wrapping, the gaps and one small size through compositions', () => {
    let tree: any
    TestRenderer.act(() => { tree = TestRenderer.create(<ActionRow><ConditionalActions /></ActionRow>) })
    const row = tree.root.findByProps({ testID: 'action-row' })
    expect(StyleSheet.flatten(row.props.style)).toEqual(expect.objectContaining({
      flexDirection: 'row', flexWrap: 'wrap', columnGap: SIZES.ways.column, rowGap: SIZES.ways.row, width: '100%',
    }))
    expect(StyleSheet.flatten(row.props.style).justifyContent).toBeUndefined()
    expect(tree.root.findAllByType('Pressable').map((button: any) => button.props.testID)).toEqual(['button-ghost-sm', 'button-primary-sm'])
  })

  it('puts a main button before a plain word and preserves disabled and pending actions', () => {
    let tree: any
    TestRenderer.act(() => { tree = TestRenderer.create(<ActionRow><PillButton variant="ghost" disabled>Cancel</PillButton><PillButton loading>Save</PillButton></ActionRow>) })
    const buttons = tree.root.findAllByType('Pressable')
    expect(buttons.map((button: any) => button.props.accessibilityState)).toEqual([
      { disabled: true, busy: true }, { disabled: true, busy: false },
    ])
  })

  it.each([160, 320, 412, 740])('keeps 44 hit areas distinct and inside a %idp parent', (width) => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<ActionRow><ConditionalActions /></ActionRow>) })
    const row = tree.root.findByProps({ testID: 'action-row' })
    const style = StyleSheet.flatten(row.props.style)
    const parent = Yoga.Node.create()
    parent.setWidth(width)
    parent.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
    parent.setFlexWrap(style.flexWrap === 'wrap' ? Yoga.WRAP_WRAP : Yoga.WRAP_NO_WRAP)
        parent.setAlignItems(style.alignItems === 'center' ? Yoga.ALIGN_CENTER : Yoga.ALIGN_FLEX_START)
    parent.setGap(Yoga.GUTTER_COLUMN, Number(style.columnGap))
    parent.setGap(Yoga.GUTTER_ROW, Number(style.rowGap))
    parent.setPadding(Yoga.EDGE_VERTICAL, style.paddingVertical ?? 0)
    applyBorderWidths(parent, style)
    const buttons = tree.root.findAllByType('Pressable')
    const boxes = buttons.map((button: { props: { style: (state: { pressed: boolean }) => StyleProp<ViewStyle> } }, index: number) => {
      const geometry = pressableStyle(button, false)
      const box = Yoga.Node.create()
      box.setHeight(Math.max(Number(geometry.height ?? 0), Number(geometry.minHeight ?? 0)))
      box.setWidth(80)
      parent.insertChild(box, index)
      return box
    })
    try {
      parent.calculateLayout(width, undefined, Yoga.DIRECTION_LTR)
      for (const [index, box] of boxes.entries()) {
        const slop = buttons[index].props.hitSlop
        expect(box.getComputedTop() - slop).toBeGreaterThanOrEqual(0)
        expect(box.getComputedTop() + box.getComputedHeight() + slop).toBeLessThanOrEqual(parent.getComputedHeight())
        expect(box.getComputedLeft() - slop).toBeGreaterThanOrEqual(-(row.props.hitSlop?.left ?? 0))
        expect(box.getComputedLeft() + box.getComputedWidth() + slop).toBeLessThanOrEqual(width + (row.props.hitSlop?.right ?? 0))
        expect(box.getComputedHeight() + slop * 2).toBeGreaterThanOrEqual(44)
      }
      const [first, last] = boxes
      expect(first!.getComputedLeft()).toBe(0)
      const apart = first!.getComputedTop() === last!.getComputedTop()
        ? last!.getComputedLeft() - first!.getComputedLeft() - first!.getComputedWidth() - buttons[0].props.hitSlop - buttons[1].props.hitSlop
        : last!.getComputedTop() - first!.getComputedTop() - first!.getComputedHeight() - buttons[0].props.hitSlop - buttons[1].props.hitSlop
      expect(apart, 'the touch areas of two ways do not overlap').toBeGreaterThanOrEqual(0)
    } finally {
      parent.freeRecursive()
      TestRenderer.act(() => tree.unmount())
    }
  })
})
