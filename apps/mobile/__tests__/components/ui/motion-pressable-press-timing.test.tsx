import { Profiler } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StyleSheet, View } from 'react-native'
import { PressScale } from '@/components/motion/press-scale'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { PillButton } from '@/components/ui/pill-button'
import { withTimingCalls } from '@/test-mocks/react-native-reanimated'

const motionOverride = vi.hoisted(() => ({ pressDuration: 151, enter: [0.11, 0.22, 0.33, 0.44] as const }))

vi.mock('@orbit/shared/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/theme')>()
  return {
    ...actual,
    motionDurations: { ...actual.motionDurations, press: motionOverride.pressDuration },
    motionEasings: { ...actual.motionEasings, enter: motionOverride.enter },
  }
})

const faceOf = (tree: ReactTestRenderer) => tree.root.findAll((node) => typeof node.type === 'string' && node.props['data-slot'] === 'press-scale')[0]!
const pressableOf = (tree: ReactTestRenderer) => tree.root.findAll((node) => typeof node.type === 'string' && String(node.type) === 'Pressable')[0]!

describe('motion pressable press timing', () => {
  beforeEach(() => { withTimingCalls.length = 0 })

  it('takes the press duration from the press token and eases the scale on the enter curve, the mobile counterpart of --ease-out', async () => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<MotionPressable onPress={vi.fn()} />) })
    const face = faceOf(tree)
    await act(() => { (pressableOf(tree).props.onPressIn as () => void)() })
    expect(StyleSheet.flatten(face.props.style)).toMatchObject({ transform: [{ scale: 0.96 }] })
    const timing = withTimingCalls.at(-1)!.config as { duration: number; easing: { bezier: number[] } }
    expect(timing.duration).toBe(151)
    expect(timing.easing.bezier).toEqual([0.11, 0.22, 0.33, 0.44])
    await act(() => tree.update(<></>))
  })

  it('renders nothing on press in and press out, for a static style and for a style function', async () => {
    const forms = [
      <MotionPressable key="static" onPress={vi.fn()} style={{ backgroundColor: 'red' }} />,
      <MotionPressable key="function" onPress={vi.fn()} style={({ pressed }) => ({ backgroundColor: pressed ? 'blue' : 'red' })} />,
      <InsetFocusPressable key="inset function" onPress={vi.fn()} style={({ pressed }) => ({ backgroundColor: pressed ? 'blue' : 'red' })}><View /></InsetFocusPressable>,
    ]
    for (const element of forms) {
      let tree!: ReactTestRenderer
      let renders = 0
      await act(() => { tree = create(<Profiler id="pressable" onRender={() => { renders += 1 }}>{element}</Profiler>) })
      const before = renders
      const host = pressableOf(tree)
      await act(() => { (host.props.onPressIn as () => void)() })
      await act(() => { (host.props.onPressOut as () => void)() })
      expect(renders - before, `renders of the ${element.key} form`).toBe(0)
      await act(() => tree.update(<></>))
    }
  })

  it('lights the face on press in and clears it on press out through the pressed patch, with no render', async () => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<MotionPressable onPress={vi.fn()} style={({ pressed }) => ({ backgroundColor: pressed ? 'blue' : undefined })} />) })
    const face = faceOf(tree)
    const host = pressableOf(tree)
    expect(StyleSheet.flatten(face.props.style)).toMatchObject({ backgroundColor: 'transparent' })
    await act(() => { (host.props.onPressIn as () => void)() })
    expect(StyleSheet.flatten(face.props.style)).toMatchObject({ backgroundColor: 'blue', transform: [{ scale: 0.96 }] })
    await act(() => { (host.props.onPressOut as () => void)() })
    expect(StyleSheet.flatten(face.props.style)).toMatchObject({ backgroundColor: 'transparent', transform: [{ scale: 1 }] })
    await act(() => tree.update(<></>))
  })

  it('shows no feedback on a disabled control and no scale on a static one', async () => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<><MotionPressable disabled onPress={vi.fn()} style={({ pressed }) => ({ backgroundColor: pressed ? 'blue' : 'red' })} /><MotionPressable static onPress={vi.fn()} style={({ pressed }) => ({ backgroundColor: pressed ? 'blue' : 'red' })} /></>) })
    const [disabled, held] = tree.root.findAll((node) => String(node.type) === 'Pressable')
    const [disabledFace, heldFace] = tree.root.findAll((node) => typeof node.type === 'string' && node.props['data-slot'] === 'press-scale')
    await act(() => { (disabled!.props.onPressIn as () => void)(); (held!.props.onPressIn as () => void)() })
    expect(StyleSheet.flatten(disabledFace!.props.style)).toMatchObject({ backgroundColor: 'red', transform: [{ scale: 1 }] })
    expect(StyleSheet.flatten(heldFace!.props.style)).toMatchObject({ backgroundColor: 'blue', transform: [{ scale: 1 }] })
    await act(() => tree.update(<></>))
  })

  it('keeps sending a face key after hover or loading makes rest and pressed equal', async () => {
    let tree!: ReactTestRenderer
    const hoverable = (hovered: boolean) => (
      <MotionPressable onPress={vi.fn()} style={({ pressed }) => ({ backgroundColor: pressed || hovered ? 'blue' : 'red' })} />
    )
    await act(() => { tree = create(hoverable(false)) })
    await act(() => { tree.update(hoverable(true)) })
    expect(tree.root.findAllByType(PressScale)[0]!.props.restStyle).toMatchObject({ backgroundColor: 'blue' })
    expect(StyleSheet.flatten(faceOf(tree).props.style)).toMatchObject({ backgroundColor: 'blue' })

    await act(() => { tree.update(<PillButton onClick={vi.fn()}>Save</PillButton>) })
    await act(() => { tree.update(<PillButton loading onClick={vi.fn()}>Save</PillButton>) })
    expect(tree.root.findAllByType(PressScale)[0]!.props.restStyle).toMatchObject({ backgroundColor: 'transparent' })
    expect(StyleSheet.flatten(faceOf(tree).props.style)).toMatchObject({ backgroundColor: 'transparent' })
    await act(() => tree.update(<></>))
  })
})
