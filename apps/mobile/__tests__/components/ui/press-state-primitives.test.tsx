import { Profiler, type ReactElement } from 'react'
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { CheckRow } from '@/components/ui/check-row'
import { Checkbox } from '@/components/ui/checkbox'
import { SelectionTray } from '@/components/habits/selection-tray'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { createTokensV2 } from '@/lib/theme'

type Host = ReactTestRenderer['root']
const faces = (root: Host) => root.findAll((node) => typeof node.type === 'string' && node.props['data-slot'] === 'press-scale')
const styleOf = (host: Host) => StyleSheet.flatten(host.props.style as StyleProp<TextStyle & ViewStyle>)
const scaleOf = (face: Host) => (styleOf(face).transform as { scale: number }[] | undefined)?.[0]?.scale ?? 1
const pressables = (root: Host) => root.findAll((node) => typeof node.type === 'string' && String(node.type) === 'Pressable' && typeof node.props.onPressIn === 'function')

async function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  let renders = 0
  await act(() => { tree = create(<Profiler id="primitive" onRender={() => { renders += 1 }}>{element}</Profiler>) })
  return { tree, renders: () => renders }
}

describe('press state of the UI primitives', () => {
  const checkbox = <Checkbox checked={false} onChange={vi.fn()} label="Done" />
  const checkRow = <CheckRow label="Walk" checked={false} onChange={vi.fn()} />

  it.each([['Checkbox', checkbox], ['CheckRow', checkRow]])('%s scales on press in and returns to rest on press out', async (_name, element) => {
    const { tree } = await mount(element)
    const host = pressables(tree.root)[0]!
    await act(() => { (host.props.onPressIn as () => void)() })
    expect(faces(tree.root).map(scaleOf)).toContain(0.96)
    await act(() => { (host.props.onPressOut as () => void)() })
    expect(faces(tree.root).map(scaleOf).every((scale) => scale === 1)).toBe(true)
    await act(() => tree.update(<></>))
  })

  it('Checkbox renders nothing on press in and press out', async () => {
    const { tree, renders } = await mount(checkbox)
    const before = renders()
    const host = pressables(tree.root)[0]!
    await act(() => { (host.props.onPressIn as () => void)() })
    await act(() => { (host.props.onPressOut as () => void)() })
    expect(renders() - before).toBe(0)
    await act(() => tree.update(<></>))
  })

  it.each([['Checkbox', <Checkbox key="c" checked={false} onChange={vi.fn()} label="Done" disabled />], ['CheckRow', <CheckRow key="r" label="Walk" checked={false} onChange={vi.fn()} disabled />]])('a disabled %s shows no press scale', async (_name, element) => {
    const { tree } = await mount(element)
    const host = pressables(tree.root)[0]!
    await act(() => { (host.props.onPressIn as () => void)() })
    expect(faces(tree.root).map(scaleOf).every((scale) => scale === 1)).toBe(true)
    await act(() => tree.update(<></>))
  })

  it('a proposed CheckRow darkens its label on press in and restores it on press out', async () => {
    const tokens = createTokensV2('purple', 'dark')
    const { tree } = await mount(<CheckRow label="Walk" checked={false} proposed onChange={vi.fn()} />)
    const label = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.children === 'Walk')[0]!
    const color = () => styleOf(label()).color
    expect(color()).toBe(tokens.fg3)
    const host = pressables(tree.root)[0]!
    await act(() => { (host.props.onPressIn as () => void)() })
    expect(color()).toBe(tokens.fg2)
    await act(() => { (host.props.onPressOut as () => void)() })
    expect(color()).toBe(tokens.fg3)
    await act(() => tree.update(<></>))
  })

  it('SelectionTray scales an action on press in and shows none for a disabled action', async () => {
    const noop = vi.fn()
    const { tree } = await mount(<SelectionTray count={2} allSelected={false} onSelectAll={noop} onDeselectAll={noop} onLog={noop} onSkip={noop} onMove={noop} onDelete={noop} onClose={noop}
      countSuffixLabel="selected" selectAllLabel="All" deselectAllLabel="None" logLabel="Log" skipLabel="Skip" moveLabel="Move" deleteLabel="Delete" closeLabel="Close" completionReadOnly completionReason="Read only" />)
    const log = tree.root.findAll((node) => node.props.accessibilityLabel === 'Log' && typeof node.props.onPressIn === 'function')[0]!
    await act(() => { (log.props.onPressIn as () => void)() })
    expect(faces(tree.root).map(scaleOf).every((scale) => scale === 1), 'a read-only log action is disabled').toBe(true)
    const del = tree.root.findAll((node) => node.props.accessibilityLabel === 'Delete' && typeof node.props.onPressIn === 'function')[0]!
    await act(() => { (del.props.onPressIn as () => void)() })
    expect(faces(tree.root).map(scaleOf)).toContain(0.96)
    await act(() => { (del.props.onPressOut as () => void)() })
    expect(faces(tree.root).map(scaleOf).every((scale) => scale === 1)).toBe(true)
    await act(() => tree.update(<></>))
  })

  it('an interactive checklist item tints its text on press and restores it on press out', async () => {
    const tokens = createTokensV2('purple', 'dark')
    const { tree } = await mount(<HabitChecklist items={[{ text: 'Stretch', isChecked: false }]} interactive onToggle={vi.fn()} />)
    const item = pressables(tree.root).find((node) => node.props.accessibilityLabel === 'Stretch')
    expect(item).toBeDefined()
    const text = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.children === 'Stretch')[0]!
    await act(() => { (item!.props.onPressIn as () => void)() })
    expect(styleOf(text()).color).toBe(tokens.fg2)
    await act(() => { (item!.props.onPressOut as () => void)() })
    expect(styleOf(text()).color).not.toBe(tokens.fg2)
    await act(() => tree.update(<></>))
  })
})
