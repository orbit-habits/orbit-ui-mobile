import React from 'react'
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { Text } from '@/components/ui/text'

const TestRenderer = require('react-test-renderer')

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

type TestNode = { type: unknown; props: Record<string, unknown>; findAll: (predicate: (node: TestNode) => boolean) => TestNode[] }

function render(element: React.ReactElement) {
  let tree!: { root: TestNode }
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  const host = () => tree.root.findAll((node) => node.type === 'Text')[0]!
  const lay = (lines: { text: string; height: number }[]) => TestRenderer.act(() => { (host().props.onTextLayout as (event: unknown) => void)({ nativeEvent: { lines } }) })
  const lineHeight = () => (StyleSheet.flatten(host().props.style as StyleProp<TextStyle>) as TextStyle).lineHeight
  return { host, lay, lineHeight }
}

describe('Text lines (mobile)', () => {
  it('reports the line count and the first line height after it lays out', () => {
    const onLines = vi.fn()
    const { lay } = render(<Text fit="label" role="row" onLines={onLines}>Notifications</Text>)
    lay([{ text: 'Notifica', height: 22 }, { text: 'tions', height: 22 }])
    expect(onLines).toHaveBeenLastCalledWith({ count: 2, firstLineHeight: 22 })
  })

  it('still calls the onTextLayout of the caller', () => {
    const onTextLayout = vi.fn()
    const { lay } = render(<Text fit="prose" role="secondary" onTextLayout={onTextLayout}>A description</Text>)
    lay([{ text: 'A description', height: 20 }])
    expect(onTextLayout).toHaveBeenCalledTimes(1)
  })

  it.each(['label', 'prose'] as const)('gives a %s text of 2 lines or more the readable line height of 1.4', (fit) => {
    const { lay, lineHeight } = render(<Text fit={fit} role="row">A title that takes two lines</Text>)
    expect(lineHeight()).toBeCloseTo(17 * 1.3, 5)
    lay([{ text: 'A title that', height: 22 }, { text: 'takes two lines', height: 22 }])
    expect(lineHeight()).toBeCloseTo(17 * 1.4, 5)
    lay([{ text: 'A title', height: 22 }])
    expect(lineHeight()).toBeCloseTo(17 * 1.3, 5)
  })

  it('keeps the declared line height when it is already larger than 1.4', () => {
    const { lay, lineHeight } = render(<Text fit="prose" role="body">Body text that wraps</Text>)
    lay([{ text: 'Body text', height: 25 }, { text: 'that wraps', height: 25 }])
    expect(lineHeight()).toBeCloseTo(16 * 1.55, 5)
  })

  it('leaves a person-typed text without a layout handler and a line height change', () => {
    const { host } = render(<Text fit="user" role="row">Typed by a person</Text>)
    expect(host().props.onTextLayout).toBeUndefined()
  })
})
