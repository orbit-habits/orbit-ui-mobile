import type { ReactElement } from 'react'
import { act, create } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { ListRow } from '@/components/ui/list-row'
import { Proposed } from '@/components/ui/proposed'
import { createTokensV2 } from '@/lib/theme'

interface TestNode {
  readonly props: Readonly<Record<string, unknown>>
  findByProps(props: Readonly<Record<string, unknown>>): TestNode
  findAllByProps(props: Readonly<Record<string, unknown>>): TestNode[]
  findAllByType(type: string): TestNode[]
}

interface TestTree {
  readonly root: TestNode
}

function render(element: ReactElement): TestTree {
  let tree: TestTree | undefined
  void act(() => {
    tree = create(element) as unknown as TestTree
  })
  if (tree == null) throw new Error('Proposed test renderer did not mount')
  return tree
}

function prop<T>(node: TestNode, name: string): T {
  return node.props[name] as T
}

function flattenedStyle(node: TestNode): Readonly<Record<string, unknown>> {
  return StyleSheet.flatten(prop(node, 'style'))
}

const compositeLabelStyle = { color: createTokensV2('purple', 'dark').fg3, fontSize: 17 }
const compositeInputStyle = { color: createTokensV2('purple', 'dark').fg1, fontSize: 16 }

function CompositeValue() {
  return (
    <View>
      <Text style={compositeLabelStyle} testID="composite-label">Suggested label</Text>
      <TextInput style={compositeInputStyle} testID="composite-input" value="Suggested input" />
    </View>
  )
}

function UnstyledCompositeValue({ testID }: Readonly<{ testID: string }>) {
  return <Text style={{ fontSize: 17 }} testID={testID}>Unstyled composite</Text>
}

describe('Proposed on mobile', () => {
  it('renders the labelled dashed treatment at the scope radius', () => {
    const tree = render(
      <Proposed proposed scope="field" label="Proposed by Orbit">
        <Text testID="suggested-value">Suggested value</Text>
      </Proposed>,
    )
    const wrapper = tree.root.findByProps({ testID: 'proposed-field' })
    expect(prop(wrapper, 'accessible')).toBe(false)
    expect(prop(tree.root.findByProps({ testID: 'proposed-field-label' }), 'accessibilityLabel')).toBe('Proposed by Orbit')
    expect(prop(wrapper, 'style')).toMatchObject({ borderRadius: 12, borderStyle: 'dashed' })
    expect(flattenedStyle(tree.root.findByProps({ testID: 'suggested-value' }))).toMatchObject({ color: createTokensV2('purple', 'dark').fg3 })
  })

  it('returns the child untouched when the state is off', () => {
    const tree = render(
      <Proposed proposed={false} scope="block" label="Proposed by Orbit">
        <Text testID="child">Value</Text>
      </Proposed>,
    )
    expect(tree.root.findByProps({ testID: 'child' })).toBeDefined()
    expect(tree.root.findAllByProps({ testID: 'proposed-block' })).toHaveLength(0)
    expect(prop(tree.root.findByProps({ testID: 'child' }), 'style')).toBeUndefined()
  })

  it('preserves the explicit token colors rendered by a design-system child', () => {
    const tree = render(
      <Proposed proposed scope="row" label="Proposed by Orbit">
        <ListRow description="Supporting words" readOnly title="Design-system value" value="Daily" />
      </Proposed>,
    )
    const tokens = createTokensV2('purple', 'dark')
    const listRowText = tree.root.findAllByType('Text').filter((node) =>
      ['Design-system value', 'Supporting words', 'Daily'].includes(prop<string>(node, 'children')))

    expect(listRowText.map((node) => prop(node, 'children'))).toEqual([
      'Design-system value',
      'Supporting words',
      'Daily',
    ])
    expect(listRowText.map((node) => flattenedStyle(node).color)).toEqual([
      tokens.fg1,
      tokens.fg3,
      tokens.fg3,
    ])
  })

  it('leaves the explicit token colors owned by a composite child unaltered', () => {
    const tree = render(
      <Proposed proposed scope="row" label="Proposed by Orbit">
        <CompositeValue />
      </Proposed>,
    )

    expect(prop(tree.root.findByProps({ testID: 'composite-label' }), 'style')).toBe(compositeLabelStyle)
    expect(prop(tree.root.findByProps({ testID: 'composite-input' }), 'style')).toBe(compositeInputStyle)
    expect(flattenedStyle(tree.root.findByProps({ testID: 'composite-label' })).color).toBe(compositeLabelStyle.color)
    expect(flattenedStyle(tree.root.findByProps({ testID: 'composite-input' })).color).toBe(compositeInputStyle.color)
  })

  it('renders unstyled composite output with the exact same flattened style inside and outside', () => {
    const tree = render(
      <>
        <UnstyledCompositeValue testID="outside-composite" />
        <Proposed proposed scope="row" label="Proposed by Orbit">
          <UnstyledCompositeValue testID="inside-composite" />
        </Proposed>
      </>,
    )
    const renderedText = tree.root.findAllByType('Text')
    const outsideText = renderedText.find((node) => prop(node, 'testID') === 'outside-composite')!
    const insideText = renderedText.find((node) => prop(node, 'testID') === 'inside-composite')!
    const outsideStyle = flattenedStyle(outsideText)
    const insideStyle = flattenedStyle(insideText)

    expect(insideStyle).toEqual(outsideStyle)
    expect(insideStyle).toEqual({ fontSize: 17 })
  })

  it('tints unstyled nested text and text input through arrays and fragments', () => {
    const tree = render(
      <Proposed proposed scope="row" label="Proposed by Orbit">
        <>
          {[
            <View key="nested">
              <Text style={{ fontSize: 17 }} testID="nested-text">Nested value</Text>
            </View>,
            <TextInput key="input" style={{ fontSize: 16 }} testID="nested-input" value="Nested input" />,
            <Pressable key="pressable">
              <Text testID="pressable-text">Pressable value</Text>
            </Pressable>,
          ]}
        </>
      </Proposed>,
    )
    const proposedColor = createTokensV2('purple', 'dark').fg3

    expect(flattenedStyle(tree.root.findByProps({ testID: 'nested-text' }))).toMatchObject({ color: proposedColor, fontSize: 17 })
    expect(flattenedStyle(tree.root.findByProps({ testID: 'nested-input' }))).toMatchObject({ color: proposedColor, fontSize: 16 })
    expect(flattenedStyle(tree.root.findByProps({ testID: 'pressable-text' }))).toMatchObject({ color: proposedColor })
  })

  it('keeps an explicit native text color and stops the walk there', () => {
    const explicitForeground = createTokensV2('purple', 'dark').fg1
    const tree = render(
      <Proposed proposed scope="row" label="Proposed by Orbit">
        <Text style={{ color: explicitForeground }} testID="explicit-text">
          <Text testID="explicit-text-child">Explicit value</Text>
        </Text>
      </Proposed>,
    )

    expect(flattenedStyle(tree.root.findByProps({ testID: 'explicit-text' })).color).toBe(explicitForeground)
    expect(prop(tree.root.findByProps({ testID: 'explicit-text-child' }), 'style')).toBeUndefined()
  })

  it('wraps bare string and number children in fg3 native Text', () => {
    const tree = render(
      <Proposed proposed scope="block" label="Proposed by Orbit">
        Bare value
        {42}
      </Proposed>,
    )
    const wrappedValues = tree.root.findAllByType('Text').filter((node) => {
      const value = prop(node, 'children')
      return value === 'Bare value' || value === 42
    })

    expect(wrappedValues.map((node) => prop(node, 'children'))).toEqual(['Bare value', 42])
    expect(wrappedValues.map((node) => flattenedStyle(node).color)).toEqual([
      createTokensV2('purple', 'dark').fg3,
      createTokensV2('purple', 'dark').fg3,
    ])
  })

  it('keeps the hairline and status announcement full-strength', () => {
    const tree = render(
      <Proposed proposed scope="row" label="Proposed by Orbit">
        <Text testID="full-strength-value">Value</Text>
      </Proposed>,
    )
    const wrapperStyle = prop<Record<string, unknown>>(tree.root.findByProps({ testID: 'proposed-row' }), 'style')
    const labelStyle = prop<Record<string, unknown>>(tree.root.findByProps({ testID: 'proposed-row-label' }), 'style')
    const valueStyle = flattenedStyle(tree.root.findByProps({ testID: 'full-strength-value' }))

    expect(wrapperStyle).toMatchObject({ borderStyle: 'dashed', borderWidth: 1 })
    expect(wrapperStyle.opacity).toBeUndefined()
    expect(labelStyle.opacity).toBeUndefined()
    expect(valueStyle.opacity).toBeUndefined()
  })

  it('announces the treatment separately from interactive descendants', () => {
    const tree = render(
      <Proposed proposed scope="row" label="Proposed by Orbit">
        <Pressable accessibilityLabel="Row control" accessibilityRole="button" onPress={() => undefined}>
          <Text>Control</Text>
        </Pressable>
        <Pressable accessibilityLabel="Edit row" accessibilityRole="button" onPress={() => undefined}>
          <Text>Edit</Text>
        </Pressable>
      </Proposed>,
    )

    expect(prop(tree.root.findByProps({ testID: 'proposed-row' }), 'accessible')).toBe(false)
    expect(prop(tree.root.findByProps({ testID: 'proposed-row-label' }), 'accessibilityLabel')).toBe('Proposed by Orbit')
    expect(tree.root.findByProps({ accessibilityLabel: 'Row control' })).toBeDefined()
    expect(tree.root.findByProps({ accessibilityLabel: 'Edit row' })).toBeDefined()
  })

  it('depends only on caller words, not locale defaults', () => {
    const tree = render(
      <Proposed proposed scope="row" label="Suggested">
        <Text testID="caller-words">Caller words</Text>
      </Proposed>,
    )
    expect(prop(tree.root.findByProps({ testID: 'proposed-row-label' }), 'accessibilityLabel')).toBe('Suggested')
    expect(tree.root.findByProps({ testID: 'caller-words' })).toBeDefined()
  })

  it('keeps a nested TextInput mounted with the dashed border only while proposed when keepMounted is on', () => {
    let tree!: ReturnType<typeof create>
    void act(() => {
      tree = create(
        <Proposed keepMounted proposed scope="field" label="Proposed by Orbit">
          <View>
            <TextInput testID="nested-words" value="todo mês" />
          </View>
        </Proposed>,
      )
    })
    const root = tree.root as unknown as TestNode
    const wrapper = root.findByProps({ testID: 'proposed-field' })
    const input = root.findByProps({ testID: 'nested-words' })
    expect(flattenedStyle(wrapper)).toMatchObject({ borderStyle: 'dashed', borderWidth: 1 })

    void act(() => {
      tree.update(
        <Proposed keepMounted proposed={false} scope="field" label="Proposed by Orbit">
          <View>
            <TextInput testID="nested-words" value="sexta" />
          </View>
        </Proposed>,
      )
    })
    expect(root.findByProps({ testID: 'nested-words' })).toBe(input)
    expect(prop(wrapper, 'testID')).toBeUndefined()
    expect(flattenedStyle(wrapper).borderStyle).toBeUndefined()
  })
})

it('paints the inset proposal marker above an opaque child without consuming layout', () => {
  const tree = render(<Proposed proposed inset scope="block" label="Proposed by Orbit">
    <View testID="opaque-child" style={{ backgroundColor: createTokensV2('orange', 'light').bgCard }} />
  </Proposed>)
  const wrapper = tree.root.findByProps({ testID: 'proposed-block' })
  expect(flattenedStyle(wrapper).borderWidth).toBeUndefined()
  const markers = tree.root.findAllByType('View').filter((node) => node.props.testID === 'proposed-block-outline')
  expect(markers).toHaveLength(1)
  expect(flattenedStyle(markers[0]!)).toMatchObject({ position: 'absolute', borderWidth: 1, borderStyle: 'dashed', borderRadius: 20 })
  expect(prop(markers[0]!, 'pointerEvents')).toBe('none')
  expect(prop(markers[0]!, 'importantForAccessibility')).toBe('no-hide-descendants')
  const children = prop<ReactElement[]>(wrapper, 'children')
  expect(children.at(-1)?.props).toMatchObject({ testID: 'proposed-block-outline' })
})
