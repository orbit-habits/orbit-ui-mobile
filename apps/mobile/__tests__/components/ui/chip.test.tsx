import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Chip } from '@/components/ui/chip'
import { createTokensV2 } from '@/lib/theme'
import { __resetTestHostConfig } from '@/test-mocks/react-native'
import { controlStyle } from '@/__tests__/support/press-feedback'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'

const TestRenderer = require('react-test-renderer')
const tokens = createTokensV2('orange', 'dark')

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  children?: readonly unknown[]
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

function renderChip(element: React.ReactElement) {
  let tree!: { root: TestNode; toJSON: () => Parameters<typeof measureProfileRow>[0] }
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  const control = tree.root.findAll((node) => node.type === 'Pressable')[0]!
  const label = tree.root.findAll((node) => node.type === 'Text')[0]!
  return { tree, control, label }
}

describe('Chip (mobile)', () => {
  afterEach(() => {
    __resetTestHostConfig()
  })

  it('marks a disabled chip as a disabled button with the disabled look and its accessible name', () => {
    const onPress = vi.fn()
    const { control } = renderChip(<Chip disabled onPress={onPress} accessibilityLabel="When, Today, Locked">Today</Chip>)
    expect(control.props.disabled).toBe(true)
    expect(control.props.onPress).toBeUndefined()
    expect(control.props.accessibilityRole).toBe('button')
    expect(control.props.accessibilityLabel).toBe('When, Today, Locked')
    expect(control.props.accessibilityState).toEqual({ selected: false, disabled: true })
    expect(controlStyle(control)).toMatchObject({ backgroundColor: tokens.bgElev, opacity: 0.5 })
    TestRenderer.act(() => { (control.props.onPressIn as (() => void) | undefined)?.() })
    expect(controlStyle(control)).toMatchObject({ backgroundColor: tokens.bgElev, opacity: 0.5, transform: [{ scale: 1 }] })
    TestRenderer.act(() => { (control.props.onPressOut as (() => void) | undefined)?.() })
    expect(renderChip(<Chip onPress={onPress}>Today</Chip>).control.props.accessibilityState).toEqual({ selected: false })
  })

  it('keeps a whole chip label on one line with no ellipsis and grows the chip to hold its label', () => {
    expect(renderChip(<Chip onPress={vi.fn()}>One-time task</Chip>).label.props.numberOfLines).toBe(1)
    const { tree, control, label } = renderChip(
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Chip whole onPress={vi.fn()} accessibilityLabel="Type, One-time task">One-time task</Chip>
        <Chip whole onPress={vi.fn()} accessibilityLabel="When, Every day">Every day</Chip>
        <Chip whole onPress={vi.fn()} accessibilityLabel="Reminder, With a reminder">With a reminder</Chip>
      </View>,
    )
    expect(label.props.numberOfLines).toBeUndefined()
    expect(StyleSheet.flatten(control.props.style as StyleProp<ViewStyle>).flexShrink).toBe(0)
    const measured = measureProfileRow(tree.toJSON(), 256, 1)
    expect(measured.controls.reduce((sum, item) => sum + item.width, 0)).toBeGreaterThan(256)
    for (const text of measured.texts) {
      expect(text).toMatchObject({ lines: 1, clipped: false })
    }
  })
})
