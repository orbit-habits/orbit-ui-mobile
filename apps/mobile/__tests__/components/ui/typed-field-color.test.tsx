import React, { useState } from 'react'
import { StyleSheet, type TextStyle } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { TypedTextInput } from '@/components/ui/typed-text-input'
import { BottomSheetAppTextInput } from '@/components/ui/bottom-sheet-app-text-input'
import { Input } from '@/components/ui/input'
import { createTokensV2 } from '@/lib/theme'

interface RenderedNode {
  type: unknown
  parent: RenderedNode | null
  props: {
    value: string
    style: TextStyle
    placeholderTextColor: string
    children?: React.ReactNode
    onChangeText: (value: string) => void
    onFocus: (event: object) => void
    onBlur: (event: object) => void
  }
  findByType: (type: string) => RenderedNode
  findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[]
}
interface RenderedTree {
  root: RenderedNode
  unmount: () => void
}
const renderer: {
  create: (element: React.ReactElement) => RenderedTree
  act: (callback: () => void) => void
} = require('react-test-renderer')
const theme = vi.hoisted(() => ({ currentScheme: 'orange', currentTheme: 'dark' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => theme }))

function Field({ kind, multiline }: Readonly<{ kind: string; multiline: boolean }>) {
  const [value, setValue] = useState('')
  if (kind === 'Input') return multiline ? <Input label="Name" value={value} onChange={setValue} multiline /> : <Input label="Name" value={value} onChange={setValue} />
  const Primitive = kind === 'TypedTextInput' ? TypedTextInput : BottomSheetAppTextInput
  return <Primitive accessibilityLabel="Name" value={value} onChangeText={setValue} multiline={multiline} onFocus={vi.fn()} onBlur={vi.fn()} style={{ color: 'transparent', paddingHorizontal: 8 }} />
}

describe.each(['light', 'dark'] as const)('typed field foreground in %s', (mode) => {
  it.each(['Input', 'BottomSheetAppTextInput', 'TypedTextInput'].flatMap((kind) => [false, true].map((multiline) => ({ kind, multiline }))))('paints $kind multiline=$multiline with the theme foreground after typing and focus', ({ kind, multiline }) => {
    theme.currentTheme = mode
    const tokens = createTokensV2('orange', mode)
    let tree!: ReturnType<typeof renderer.create>
    renderer.act(() => { tree = renderer.create(<Field kind={kind} multiline={multiline} />) })
    const control = () => tree.root.findByType('TextInput')
    renderer.act(() => { control().props.onChangeText('testtxxx'); control().props.onFocus({}) })
    expect(control().props.value).toBe('testtxxx')
    expect(StyleSheet.flatten(control().props.style).color).toBe(tokens.fg1)
    expect(control().props.placeholderTextColor).toBe(tokens.fg3)
    if (kind !== 'Input') expect(StyleSheet.flatten(control().props.style).paddingHorizontal).toBe(8)
    renderer.act(() => control().props.onBlur({}))
    expect(StyleSheet.flatten(control().props.style).color).toBe(tokens.fg1)
    renderer.act(() => tree.unmount())
  })
})

const propOf = (node: { props: unknown }, name: string) => (node.props as Record<string, unknown>)[name]

describe('understood words of a typed phrase', () => {
  it('lists each understood word of the multiline input as one chip after the field, named by its label', () => {
    let tree!: ReturnType<typeof renderer.create>
    renderer.act(() => { tree = renderer.create(<Input label="Habit" value="Run Monday at 08:00" onChange={vi.fn()} multiline marks={[{ start: 4, end: 10 }, { start: 14, end: 19 }]} marksLabel="Understood" />) })
    const list = tree.root.findAll((node) => propOf(node, 'accessibilityRole') === 'list')[0]!
    expect(list.findAll((node) => node.type === 'Text' && typeof node.props.children === 'string' && propOf(node, 'accessibilityLabel') === undefined).map((node) => node.props.children)).toEqual(['Monday', '08:00'])
    expect(list.findAll((node) => propOf(node, 'accessibilityLabel') === 'Understood')).not.toHaveLength(0)
    renderer.act(() => tree.unmount())
  })
})
