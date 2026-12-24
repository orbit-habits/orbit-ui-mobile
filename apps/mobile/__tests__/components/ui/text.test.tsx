import React from 'react'
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { typeRoles } from '@orbit/shared/theme'
import { PersonalText } from '@/components/ui/personal-text'
import { Text } from '@/components/ui/text'

const TestRenderer = require('react-test-renderer')

vi.mock('react-native-reanimated', async (importOriginal) => {
  const actual = await importOriginal<{ default: object }>()
  const { createElement } = await import('react')
  const createAnimatedComponent = (component: React.ElementType) => (props: object) => createElement('AnimatedHost', null, createElement(component, props))
  return { ...actual, default: { ...actual.default, createAnimatedComponent } }
})

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

type TestNode = { type: unknown; props: Record<string, unknown>; findAll: (predicate: (node: TestNode) => boolean) => TestNode[] }

function render(element: React.ReactElement) {
  let tree!: { root: TestNode }
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  const host = () => tree.root.findAll((node) => node.type === 'Text')[0]!
  const lay = (lines: { text: string; height: number }[]) => TestRenderer.act(() => { (host().props.onTextLayout as (event: unknown) => void)({ nativeEvent: { lines } }) })
  const lineHeight = () => StyleSheet.flatten(host().props.style as StyleProp<TextStyle>).lineHeight
  return { tree, host, lay, lineHeight }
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
    const { size, lineHeight: leading } = typeRoles.row
    expect(lineHeight()).toBeCloseTo(size * leading, 5)
    lay([{ text: 'A title that', height: 22 }, { text: 'takes two lines', height: 22 }])
    expect(lineHeight()).toBeCloseTo(size * 1.4, 5)
    lay([{ text: 'A title', height: 22 }])
    expect(lineHeight()).toBeCloseTo(size * leading, 5)
  })

  it('keeps the declared line height when it is already larger than 1.4', () => {
    const { lay, lineHeight } = render(<Text fit="prose" role="body">Body text that wraps</Text>)
    lay([{ text: 'Body text', height: 25 }, { text: 'that wraps', height: 25 }])
    expect(lineHeight()).toBeCloseTo(typeRoles.body.size * typeRoles.body.lineHeight, 5)
  })

  it('leaves a person-typed text without a layout handler and a line height change', () => {
    const { host } = render(<Text fit="user" role="row">Typed by a person</Text>)
    expect(host().props.onTextLayout).toBeUndefined()
  })
})

describe('Text press tint (mobile)', () => {
  const pressTint = { color: '#123456' }
  const texts = (element: React.ReactElement) => {
    const { root } = render(element).tree
    const hosts = root.findAll((node) => node.type === 'Text' && node.props['data-fit'] !== undefined)
    const animated = root.findAll((node) => node.type === 'AnimatedHost')
    return { hosts, animated, colors: hosts.map((node) => StyleSheet.flatten(node.props.style as StyleProp<TextStyle>).color) }
  }

  it('renders the animated host and puts the tint over the tone', () => {
    const { animated, colors } = texts(<Text fit="label" tone="fg1" pressTint={pressTint}>Read</Text>)
    expect(animated).toHaveLength(1)
    expect(colors).toEqual(['#123456'])
  })

  it('renders the plain host when it has no tint', () => {
    const { hosts, animated } = texts(<Text fit="label" tone="fg1">Read</Text>)
    expect(animated).toHaveLength(0)
    expect(hosts).toHaveLength(1)
  })

  it.each([
    ['one word', <PersonalText key="word" pressTint={pressTint}>Read</PersonalText>, 1],
    ['a measured one-word name', <PersonalText key="measured" pressTint={pressTint} onClampedChange={() => {}}>Read</PersonalText>, 1],
    ['two lines', <PersonalText key="lines" pressTint={pressTint}>Read every day</PersonalText>, 1],
    ['expanded lines', <PersonalText key="expanded" pressTint={pressTint} expanded>Read every day</PersonalText>, 1],
  ])('tints the personal text of %s', (_name, element, count) => {
    const { animated, colors } = texts(element)
    expect(animated).toHaveLength(count)
    expect(colors).toEqual(Array(count).fill('#123456'))
  })
})
