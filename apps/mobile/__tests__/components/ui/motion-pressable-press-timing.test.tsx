import { Profiler, type ReactElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StyleSheet, View } from 'react-native'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { QuestionBlockController } from '@orbit/shared/chat'
import { questionBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import { CalendarHeader } from '@/app/(tabs)/calendar/_components/calendar-shell'
import { PreviewItemTitle } from '@/components/chat/preview-item-title'
import { QuestionControls } from '@/components/chat/question-controls'
import { CheckCircle } from '@/components/habits/habit-row-check-circle'
import { HabitRowTrailing } from '@/components/habits/habit-row-trailing'
import { PressScale } from '@/components/motion/press-scale'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { PillButton } from '@/components/ui/pill-button'
import { createTokensV2 } from '@/lib/theme'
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

  it('renders nothing on press in and press out, for a static style, a style function and a function child', async () => {
    const forms = [
      <MotionPressable key="static" onPress={vi.fn()} style={{ backgroundColor: 'red' }} />,
      <MotionPressable key="function" onPress={vi.fn()} style={({ pressed }) => ({ backgroundColor: pressed ? 'blue' : 'red' })} />,
      <InsetFocusPressable key="inset function" onPress={vi.fn()} style={({ pressed }) => ({ backgroundColor: pressed ? 'blue' : 'red' })}><View /></InsetFocusPressable>,
      <InsetFocusPressable key="inset function child" onPress={vi.fn()}>{() => <View />}</InsetFocusPressable>,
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

  it('gives a function child no pressed, so a child that spreads its state renders nothing on press', async () => {
    let tree!: ReactTestRenderer
    let renders = 0
    let keys: string[] = []
    await act(() => { tree = create(<Profiler id="spread" onRender={() => { renders += 1 }}><InsetFocusPressable onPress={vi.fn()}>{(state) => { keys = Object.keys({ ...state }); return <View /> }}</InsetFocusPressable></Profiler>) })
    const before = renders
    const host = pressableOf(tree)
    await act(() => { (host.props.onPressIn as () => void)() })
    await act(() => { (host.props.onPressOut as () => void)() })
    expect(keys).toEqual(['focused', 'press'])
    expect(renders - before).toBe(0)
    await act(() => tree.update(<></>))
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

const tokens = createTokensV2('orange', 'dark')
const scale = questionBlockFixture.questions.find((question) => question.type === 'scale')!
const hostsOf = (node: ReactTestInstance, type: string) => node.findAll((found) => String(found.type) === type)
const styleOf = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) as { backgroundColor?: string; color?: string }
const checkFill = (control: ReactTestInstance) => styleOf(hostsOf(control, 'AnimatedView').find((node) => node.props.testID === 'habit-check')!).backgroundColor
const layerFill = (slot: string) => (control: ReactTestInstance) => styleOf(hostsOf(control, 'View').find((node) => node.props[slot] !== undefined)!).backgroundColor
const textColor = (control: ReactTestInstance) => styleOf(hostsOf(control, 'Text').find((node) => node.props['data-fit'] === 'user')!).color

const pressedControls: readonly Readonly<{
  name: string
  element: ReactElement
  control: (props: Record<string, any>) => boolean
  painted: (control: ReactTestInstance) => string | undefined
  rest: string
  down: string
}>[] = [
  { name: 'habit check circle', element: <CheckCircle state="empty" disabled={false} onToggle={vi.fn()} accessibilityLabel="Log habit" />,
    control: (props) => props.accessibilityLabel === 'Log habit', painted: checkFill, rest: 'transparent', down: tokens.bgHover },
  { name: 'parent habit ring', element: <HabitRowTrailing habit={createMockHabit({ title: 'Read' })} hasChildren childrenDone={1} childrenTotal={3} isDoneForRange={false} canLog
    dotState="empty" hasMenuActions={false} actions={{}} tokens={tokens} onToggleStatus={vi.fn()} completionReadOnly={false} completionStatusUnavailable={false} />,
    control: (props) => String(props.accessibilityLabel).endsWith('1/3'), painted: checkFill, rest: 'transparent', down: tokens.bgHover },
  { name: 'proposed preview title', element: <PreviewItemTitle title="Read" proposed />,
    control: (props) => props.accessibilityLabel === 'Read', painted: textColor, rest: tokens.fg3, down: tokens.fg2 },
  { name: 'question scale option', element: <QuestionControls question={scale} answer={undefined} disabled={false} controller={new QuestionBlockController()} words={{ required: 'Required' } as never} />,
    control: (props) => props.accessibilityLabel === '3', painted: layerFill('data-slot'), rest: 'transparent', down: tokens.bgHover },
  { name: 'calendar month picker chevron', element: <CalendarHeader currentMonth={new Date(2025, 0, 1)} todayKey="2025-01-01" previousMonthLabel="Previous" nextMonthLabel="Next"
    onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()} tokens={tokens} />,
    control: (props) => props.accessibilityState?.expanded === false, painted: layerFill('data-press-fill'), rest: 'transparent', down: tokens.bgHover },
]

describe('function child press paint', () => {
  it.each(pressedControls)('paints the $name on press in and press out with no render', async ({ element, control, painted, rest, down }) => {
    let tree!: ReactTestRenderer
    let renders = 0
    await act(() => { tree = create(<Profiler id="control" onRender={() => { renders += 1 }}>{element}</Profiler>) })
    const host = () => hostsOf(tree.root, 'Pressable').find((node) => control(node.props))!
    expect(painted(host())).toBe(rest)
    const before = renders
    await act(() => { (host().props.onPressIn as () => void)() })
    expect(painted(host())).toBe(down)
    await act(() => { (host().props.onPressOut as () => void)() })
    expect(painted(host())).toBe(rest)
    expect(renders - before).toBe(0)
    await act(() => tree.update(<></>))
  })

  it('paints the clamped proposed text on press in with no render', async () => {
    let tree!: ReactTestRenderer
    let renders = 0
    await act(() => { tree = create(<Profiler id="details" onRender={() => { renders += 1 }}><PersonalTextDetails proposed>Read two pages</PersonalTextDetails></Profiler>) })
    const measured = hostsOf(tree.root, 'Text').find((node) => node.props.onTextLayout && !node.props['data-fit'])!
    await act(() => { (measured.props.onTextLayout as (event: unknown) => void)({ nativeEvent: { lines: [{ text: 'Read ' }, { text: 'two ' }, { text: 'pages' }] } }) })
    const host = () => hostsOf(tree.root, 'Pressable')[0]!
    expect(textColor(host())).toBe(tokens.fg3)
    const before = renders
    await act(() => { (host().props.onPressIn as () => void)() })
    expect(textColor(host())).toBe(tokens.fg2)
    await act(() => { (host().props.onPressOut as () => void)() })
    expect(renders - before).toBe(0)
    await act(() => tree.update(<></>))
  })
})
