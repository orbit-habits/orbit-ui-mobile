import React, { Profiler, useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { ScrollView, StyleSheet, TextInput, type StyleProp, type ViewStyle } from 'react-native'
import { TrueSheet } from '@lodev09/react-native-true-sheet'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { controlStyle } from '@/__tests__/support/press-feedback'
import { createTokensV2 } from '@/lib/theme'
import { Select } from '@/components/ui/select'
import { Sheet } from '@/components/ui/sheet'
import { __emitKeyboardEvent, __focusHost, __resetTestHostConfig, __setTouchMode } from '../../../test-mocks/react-native'

vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheetOverlay: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  TrueSheet: class extends React.Component<{ children?: React.ReactNode; footer?: React.ReactNode }> {
    present = () => Promise.resolve()
    dismiss = () => Promise.resolve()
    render() { return <>{this.props.children}{this.props.footer}</> }
  },
}))

const options = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }, { value: 'c', label: 'Charlie', disabled: true }]
function Example({ onChange, disabled = false }: Readonly<{ onChange: (value: string) => void; disabled?: boolean }>) {
  const [value, setValue] = useState('a')
  const [count, setCount] = useState('')
  return <Sheet open title="Reminders"><TextInput accessibilityLabel="Count" value={count} onChangeText={setCount} />
    <Select label="Units" value={value} disabled={disabled} options={options} onChange={(next) => { setValue(next); onChange(next) }} />
  </Sheet>
}
function hosts(tree: ReactTestRenderer) { return tree.root.findAll((node) => typeof node.type === 'string') }

describe('native Select in the form sheet', () => {
  beforeEach(__resetTestHostConfig)
  it('opens on the first press while editing and commits after native dismissal', async () => {
    const onChange = vi.fn()
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<Example onChange={onChange} />) })
    try {
      const field = hosts(tree).find((node) => node.props.accessibilityLabel === 'Count')!
      await act(() => {
        __focusHost(field.props.__nativeTag as number)
        ;(field.props.onChangeText as (value: string) => void)('2')
        __emitKeyboardEvent('keyboardDidShow', { endCoordinates: { screenY: 400 } })
      })
      expect(tree.root.findAll((node) => node.type === ScrollView).some((node) => node.props.keyboardShouldPersistTaps === 'handled')).toBe(true)
      const trigger = () => hosts(tree).find((node) => node.props.role === 'combobox')!
      expect(trigger().props.accessibilityValue).toEqual({ text: 'Alpha' })
      await act(() => (trigger().props.onPress as () => void)())
      expect(tree.root.findAll((node) => node.type === TrueSheet)).toHaveLength(2)
      const choices = hosts(tree).filter((node) => node.props.role === 'option')
      expect(choices.map((node) => node.props.focusable)).toEqual([true, true, false])
      expect(choices[0]!.props.accessibilityState).toMatchObject({ selected: true })
      expect(choices[2]!.props.accessibilityState).toMatchObject({ disabled: true })
      await act(() => (choices[1]!.props.onPress as () => void)())
      expect(onChange).not.toHaveBeenCalled()
      expect(tree.root.findAll((node) => node.type === TrueSheet)).toHaveLength(2)
      await act(() => (tree.root.findAll((node) => node.type === TrueSheet)[1]!.props.onDidDismiss as () => void)())
      expect(onChange).toHaveBeenCalledExactlyOnceWith('b')
      expect(trigger().props.accessibilityValue).toEqual({ text: 'Beta' })
      expect(tree.root.findAll((node) => node.type === TrueSheet)).toHaveLength(1)
    } finally { await act(() => tree.update(<></>)) }
  })

  it('leaves the value unchanged when the sheet is dismissed without choosing', async () => {
    const onChange = vi.fn()
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<Example onChange={onChange} />) })
    try {
      await act(() => (hosts(tree).find((node) => node.props.role === 'combobox')!.props.onPress as () => void)())
      await act(() => (tree.root.findAll((node) => node.type === TrueSheet)[1]!.props.onDidDismiss as () => void)())
      expect(onChange).not.toHaveBeenCalled()
      expect(hosts(tree).find((node) => node.props.role === 'combobox')!.props.accessibilityValue).toEqual({ text: 'Alpha' })
    } finally { await act(() => tree.update(<></>)) }
  })

  it('blocks a disabled trigger', async () => {
    const onChange = vi.fn()
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<Example onChange={onChange} disabled />) })
    try {
      const trigger = hosts(tree).find((node) => node.props.role === 'combobox')!
      expect(trigger.props.disabled).toBe(true)
      await act(() => (trigger.props.onPress as () => void)())
      expect(tree.root.findAll((node) => node.type === TrueSheet)).toHaveLength(1)
      expect(onChange).not.toHaveBeenCalled()
    } finally { await act(() => tree.update(<></>)) }
  })
})

function chevronShown(tree: ReactTestRenderer) {
  const shown = ['chevron-rest', 'chevron-held'].map((slot) => triggerLayer(tree, slot)).filter((layer) => StyleSheet.flatten(layer.props.style as StyleProp<ViewStyle>).opacity === 1)
  expect(shown).toHaveLength(1)
  return shown[0]!.findAll((node) => node.props.size === 20 && typeof node.props.color === 'string')[0]!.props.color
}

it('paints native select hover and focus on both trigger and option', async () => {
  const tokens = createTokensV2('orange', 'light')
  let tree!: ReactTestRenderer
  await act(() => { tree = create(<Example onChange={vi.fn()} />) })
  const paint = (node: ReturnType<typeof hosts>[number]) => controlStyle(node)
  try {
    const trigger = hosts(tree).find((node) => node.props.role === 'combobox')!
    expect(chevronShown(tree)).toBe(tokens.fg3)
    await act(() => (trigger.props.onHoverIn as (() => void) | undefined)?.())
    expect(paint(trigger).backgroundColor, 'the field trigger is an underline: a hover fills nothing').toBeUndefined()
    expect(chevronShown(tree)).toBe(tokens.fg2)
    await act(() => (trigger.props.onHoverOut as (() => void) | undefined)?.())
    expect(chevronShown(tree)).toBe(tokens.fg3)
    await act(() => (trigger.props.onPress as () => void)())
    const option = hosts(tree).find((node) => node.props.role === 'option' && node.props.accessibilityLabel === 'Beta')!
    await act(() => (option.props.onHoverIn as (() => void) | undefined)?.())
    expect(paint(option).backgroundColor, 'the list is a second sheet, on the paper opposite to the field sheet').toBe(createTokensV2('orange', 'dark').bgHover)
    await act(() => { __setTouchMode(false); __focusHost(option.props.__nativeTag as number) })
    expect(hosts(tree).some((node) => ['View', 'Pressable'].includes(node.type as string) && StyleSheet.flatten<ViewStyle | undefined>(node.props.style as StyleProp<ViewStyle>)?.outlineWidth === 2)).toBe(true)
  } finally { await act(() => tree.update(<></>)) }
})

function selectTrigger(tree: ReactTestRenderer) { return hosts(tree).find((node) => node.props.role === 'combobox')! }
function triggerLayer(tree: ReactTestRenderer, slot: string) {
  return selectTrigger(tree).findAll((node) => (node.type as unknown) === 'View' && node.props['data-slot'] === slot)[0]!
}

it('draws the field trigger as a line under the chosen words, and swaps its chevron on every press', async () => {
  const tokens = createTokensV2('orange', 'light')
  let tree!: ReactTestRenderer
  await act(() => { tree = create(<Example onChange={vi.fn()} />) })
  try {
    const paint = () => controlStyle(selectTrigger(tree))
    expect(paint()).toMatchObject({ borderBottomColor: tokens.hairlineStrong, borderBottomWidth: 1.5, minHeight: 48 })
    expect(paint().backgroundColor, 'no fill at rest').toBeUndefined()
    expect(paint().borderWidth, 'no box').toBeUndefined()
    expect(chevronShown(tree)).toBe(tokens.fg3)
    await act(() => (selectTrigger(tree).props.onPressIn as () => void)())
    expect(paint().backgroundColor, 'no fill pressed').toBeUndefined()
    expect(chevronShown(tree)).toBe(tokens.fg2)
    await act(() => (selectTrigger(tree).props.onPressOut as () => void)())
    expect(chevronShown(tree)).toBe(tokens.fg3)
  } finally { await act(() => tree.update(<></>)) }
})

it('keeps a disabled field trigger without a hover or press fill', async () => {
  let tree!: ReactTestRenderer
  await act(() => { tree = create(<Example onChange={vi.fn()} disabled />) })
  try {
    await act(() => (selectTrigger(tree).props.onHoverIn as (() => void) | undefined)?.())
    await act(() => (selectTrigger(tree).props.onPressIn as () => void)())
    expect(chevronShown(tree)).toBe(createTokensV2('orange', 'light').fg3)
  } finally { await act(() => tree.update(<></>)) }
})

it('renders nothing on press in and press out of the trigger and of an option', async () => {
  let renders = 0
  let tree!: ReactTestRenderer
  await act(() => { tree = create(<Profiler id="select" onRender={() => { renders += 1 }}><Example onChange={vi.fn()} /></Profiler>) })
  const press = async (node: () => ReturnType<typeof hosts>[number], name: string) => {
    const before = renders
    await act(() => (node().props.onPressIn as () => void)())
    await act(() => (node().props.onPressOut as () => void)())
    expect(renders - before, `renders of the ${name}`).toBe(0)
  }
  try {
    await press(() => selectTrigger(tree), 'trigger')
    await act(() => (selectTrigger(tree).props.onPress as () => void)())
    await press(() => hosts(tree).find((node) => node.props.role === 'option' && node.props.accessibilityLabel === 'Beta')!, 'option')
  } finally { await act(() => tree.update(<></>)) }
})
