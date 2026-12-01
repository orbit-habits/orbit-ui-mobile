import React from 'react'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Chip } from '@/components/ui/chip'
import { createTokensV2 } from '@/lib/theme'
import { __focusHost, __getFocusedNativeTag, __resetTestHostConfig, __setTouchMode } from '@/test-mocks/react-native'

const TestRenderer = require('react-test-renderer')
const tokens = createTokensV2('orange', 'dark')

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

function renderChip(element: React.ReactElement) {
  let tree!: { root: TestNode }
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  const control = tree.root.findAll((node) => node.type === 'Pressable' || (node.type === 'View' && node.props.accessibilityRole === 'text'))[0]!
  const label = tree.root.findAll((node) => node.type === 'Text')[0]!
  return { tree, control, label }
}

describe('Chip (mobile)', () => {
  afterEach(() => {
    __resetTestHostConfig()
  })

  it('marks a disabled chip as a disabled button', () => {
    const { control } = renderChip(<Chip disabled onPress={vi.fn()} accessibilityLabel="When, Today, Locked">Today</Chip>)
    expect(control.props.disabled).toBe(true)
    expect(control.props.accessibilityRole).toBe('button')
    expect(control.props.accessibilityState).toMatchObject({ disabled: true })
  })

  it('renders a chip with no press as read-only text with no pressed fill, scale or focus stop', () => {
    const { tree, control } = renderChip(<Chip accessibilityLabel="Track, Weekly">Weekly</Chip>)
    expect(tree.root.findAll((node) => node.type === 'Pressable')).toHaveLength(0)
    expect(control.type).toBe('View')
    expect(control.props.accessibilityRole).toBe('text')
    expect(control.props.accessibilityLabel).toBe('Track, Weekly')
    expect(control.props.focusable).toBe(false)
    expect(control.props.onPressIn).toBeUndefined()
    expect(control.props.accessibilityState).toBeUndefined()
    expect(StyleSheet.flatten(control.props.style as StyleProp<ViewStyle>).backgroundColor).toBe(tokens.bgElev)
    const ring = control.findAll((node) => typeof node.type === 'string' && node.props.testID === 'selection-ring')[0]
    expect(StyleSheet.flatten(ring?.props.style as StyleProp<ViewStyle>)).toMatchObject({ borderWidth: 1, borderColor: tokens.hairline })
    TestRenderer.act(() => {
      __setTouchMode(false)
      __focusHost(control.props.__nativeTag as number)
    })
    expect(__getFocusedNativeTag()).toBeNull()
  })

  it('keeps a whole chip label free of the one line ellipsis', () => {
    expect(renderChip(<Chip onPress={vi.fn()}>One time task</Chip>).label.props.numberOfLines).toBe(1)
    expect(renderChip(<Chip whole onPress={vi.fn()}>One time task</Chip>).label.props.numberOfLines).toBeUndefined()
  })
})
