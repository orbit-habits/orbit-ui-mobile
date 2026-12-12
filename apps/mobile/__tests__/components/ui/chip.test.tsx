import React from 'react'
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Chip } from '@/components/ui/chip'
import { Calendar } from '@/components/ui/icons'
import { createTokensV2 } from '@/lib/theme'
import { __focusHost, __getFocusedNativeTag, __resetTestHostConfig, __setTouchMode } from '@/test-mocks/react-native'
import { controlStyle } from '@/__tests__/support/press-feedback'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'

const TestRenderer = require('react-test-renderer')
const tokens = createTokensV2('orange', 'dark')

const weekdayCadence = 'every Monday, Tuesday, Wednesday, Thursday and Friday'
const flexibleCadence = '3 vezes por semana, qualquer dia'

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

function measureWholeChipAfterDeviceLayout(container: ViewStyle, label: string) {
  const { tree } = renderChip(<View style={container}><Chip whole leading={<View style={{ width: 16, height: 16 }}><Calendar size={16} /></View>} onPress={vi.fn()}>{label}</Chip></View>)
  const naturalWidth = measureProfileRow(tree.toJSON(), 4000, 1).texts[0]!.width
  for (const node of tree.root.findAll((item) => typeof item.type === 'string' && typeof item.props.onLayout === 'function')) {
    const width = node.findAll((item) => item.type === 'Text').length > 0 ? naturalWidth : 16
    TestRenderer.act(() => { (node.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } } }) })
  }
  return { naturalWidth, ...measureProfileRow(tree.toJSON(), 256, 1) }
}

describe('Chip (mobile)', () => {
  afterEach(() => {
    __resetTestHostConfig()
  })

  it('draws every chip label through Text fit="label", with no line limit and no ellipsis, and takes no style escape', () => {
    for (const element of [
      <Chip key="0" onPress={vi.fn()}>Today</Chip>,
      <Chip key="1" variant="period" active onPress={vi.fn()}>Week</Chip>,
      <Chip key="2" disabled>Today</Chip>,
      <Chip key="3">Daily</Chip>,
      <Chip key="4" whole onPress={vi.fn()}>One-time task</Chip>,
    ]) {
      const { tree } = renderChip(element)
      const labels = tree.root.findAll((node) => node.type === 'Text')
      expect(labels.length).toBeGreaterThan(0)
      for (const label of labels) {
        expect(label.props).toMatchObject({ 'data-fit': 'label', numberOfLines: undefined, ellipsizeMode: undefined })
        expect(StyleSheet.flatten(label.props.style as StyleProp<TextStyle>)).toMatchObject({ fontFamily: 'Geist_500Medium', fontSize: 14 })
      }
    }
    const { control } = renderChip(<Chip onPress={vi.fn()} {...({ style: { width: 10 } } as object)}>Today</Chip>)
    expect(StyleSheet.flatten(control.props.style as StyleProp<ViewStyle>).width).toBeUndefined()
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

  it('renders a chip with no press as read-only text with no button role, press handler or focus stop', () => {
    const { tree } = renderChip(<Chip leading={<Calendar size={16} />} accessibilityLabel="Track, Weekly">Weekly</Chip>)
    const hosts = tree.root.findAll((node) => typeof node.type === 'string')
    expect(hosts.filter((node) => node.type === 'Pressable')).toHaveLength(0)
    for (const host of hosts) {
      expect(host.props.accessibilityRole).toBeUndefined()
      expect(host.props.onPress).toBeUndefined()
      expect(host.props.onPressIn).toBeUndefined()
      expect(host.props.focusable).toBeUndefined()
      expect(host.props.accessible ?? false, 'Android makes an accessible view a focus stop').toBe(false)
    }
    TestRenderer.act(() => {
      __setTouchMode(false)
      for (const host of hosts) __focusHost(host.props.__nativeTag as number)
    })
    expect(__getFocusedNativeTag()).toBeNull()
    const label = hosts.find((node) => node.type === 'Text')!
    expect(label.props.accessibilityLabel).toBe('Track, Weekly')
    expect(label.props.children).toBe('Weekly')
    expect(StyleSheet.flatten(hosts[0]!.props.style as StyleProp<ViewStyle>).backgroundColor).toBe(tokens.bgElev)
    const ring = hosts.find((node) => node.props.testID === 'selection-ring')!
    expect(StyleSheet.flatten(ring.props.style as StyleProp<ViewStyle>)).toMatchObject({ borderWidth: 1, borderColor: tokens.hairline })
    const plain = renderChip(<Chip>Daily</Chip>).label
    expect(plain.props.accessibilityLabel).toBeUndefined()
    expect(plain.props.children).toBe('Daily')
  })

  it('keeps a whole read-only chip label on one line', () => {
    const { tree, label } = renderChip(<View style={{ flexDirection: 'row' }}><Chip whole accessibilityLabel="Type, One-time task">One-time task</Chip></View>)
    expect(label.props.numberOfLines).toBeUndefined()
    for (const text of measureProfileRow(tree.toJSON(), 256, 1).texts) expect(text).toMatchObject({ lines: 1, clipped: false })
  })

  it('keeps a whole chip label on one line with no ellipsis and grows the chip to hold its label', () => {
    expect(renderChip(<Chip onPress={vi.fn()}>One-time task</Chip>).label.props).toMatchObject({ 'data-fit': 'label', numberOfLines: undefined, ellipsizeMode: undefined })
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

    const row = measureWholeChipAfterDeviceLayout({ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }, weekdayCadence)
    expect(row.naturalWidth).toBeGreaterThan(256)
    expect(row.texts[0]).toMatchObject({ lines: 1, clipped: false })
    expect(row.controls[0]!.width).toBeGreaterThanOrEqual(row.naturalWidth)
    const column = measureWholeChipAfterDeviceLayout({}, flexibleCadence)
    expect(column.texts[0]).toMatchObject({ lines: 1, clipped: false })
    expect(column.controls[0]!.right - column.texts[0]!.right).toBeGreaterThanOrEqual(16)
  })
})
