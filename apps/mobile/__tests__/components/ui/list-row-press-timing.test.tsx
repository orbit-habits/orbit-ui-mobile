import { Profiler } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { ListRow } from '@/components/ui/list-row'
import { withTimingCalls } from '@/test-mocks/react-native-reanimated'

const motionOverride = vi.hoisted(() => ({ pressDuration: 151, pressScale: 0.93, enter: [0.11, 0.22, 0.33, 0.44] as const }))

vi.mock('@orbit/shared/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/theme')>()
  return {
    ...actual,
    motionDurations: { ...actual.motionDurations, press: motionOverride.pressDuration },
    motionEasings: { ...actual.motionEasings, enter: motionOverride.enter },
    orbitalMotion: { ...actual.orbitalMotion, press: { ...actual.orbitalMotion.press, scale: motionOverride.pressScale } },
  }
})

describe('list row press timing', () => {
  it('takes the row press duration and curve from the shared motion tokens', async () => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<ListRow title="Frequency" onClick={vi.fn()} />) })
    const pressable = tree.root.findAll((node) => typeof node.props.onPressIn === 'function')[0]!.props as { onPressIn: (event: object) => void }
    await act(() => pressable.onPressIn({}))
    StyleSheet.flatten(tree.root.findAll((node) => node.props['data-slot'] === 'list-row-content')[0]!.props.style as StyleProp<ViewStyle>)
    const timing = withTimingCalls.at(-1)!.config as { duration: number; easing: { bezier: number[] } }
    expect(timing.duration).toBe(151)
    expect(timing.easing.bezier).toEqual([0.11, 0.22, 0.33, 0.44])
    await act(() => tree.update(<></>))
  })

  it('renders nothing on press in and press out of the row body and its trailing action', async () => {
    let tree!: ReactTestRenderer
    let renders = 0
    await act(() => { tree = create(<Profiler id="row" onRender={() => { renders += 1 }}><ListRow title="Frequency" onClick={vi.fn()} action={{ icon: 'trash', label: 'Delete', onPress: vi.fn() }} /></Profiler>) })
    const before = renders
    const hosts = tree.root.findAll((node) => String(node.type) === 'Pressable')
    expect(hosts).toHaveLength(2)
    for (const host of hosts) {
      await act(() => (host.props.onPressIn as () => void)())
      await act(() => (host.props.onPressOut as () => void)())
    }
    expect(renders - before).toBe(0)
    await act(() => tree.update(<></>))
  })

  it('scales the pressed row content by the shared press scale and returns it to rest', async () => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<ListRow title="Frequency" onClick={vi.fn()} />) })
    const pressable = tree.root.findAll((node) => typeof node.props.onPressIn === 'function')[0]!.props as { onPressIn: (event: object) => void; onPressOut: (event: object) => void }
    const content = () => StyleSheet.flatten(tree.root.findAll((node) => node.props['data-slot'] === 'list-row-content')[0]!.props.style as StyleProp<ViewStyle>)
    await act(() => pressable.onPressIn({}))
    expect(content().transform).toEqual([{ scale: motionOverride.pressScale }])
    await act(() => pressable.onPressOut({}))
    expect(content().transform).toEqual([{ scale: 1 }])
    await act(() => tree.update(<></>))
  })
})
