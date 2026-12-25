import type { ReactElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { TRACK_DRAG_START } from '@orbit/shared/theme'
import { HourRuler } from '@/components/kit/hour-ruler'
import { SIZES } from '@/components/kit/sizes'
import { Slider } from '@/components/ui/slider'
import { trackTouch } from '@/__tests__/support/track-touch'

const WIDTH = 240

async function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  await act(() => { tree = create(element) })
  const views = tree.root.findAll((node) => typeof node.type === 'string')
  await act(() => { for (const view of views) (view.props.onLayout as ((event: object) => void) | undefined)?.({ nativeEvent: { layout: { width: WIDTH, height: 48, x: 0, y: 0 } } }) })
  return tree
}

const tracks = {
  ruler: { middle: WIDTH / 2 + SIZES.ruler.side, value: '12:00', draw: (onChange: (value: never) => void) => <HourRuler value="20:00" label="Track" uses12HourClock={false} formatTime={(time) => time} onChange={onChange as (value: string) => void} /> },
  slider: { middle: WIDTH / 2, value: 5, draw: (onChange: (value: never) => void) => <Slider label="Track" value={9} valueText="9" min={0} max={10} step={1} onChange={onChange as (value: number) => void} /> },
}

it.each(['ruler', 'slider'] as const)('moves the %s with a press and with a sideways drag, and leaves it alone while the finger scrolls the page', async (name) => {
  const { middle, value, draw } = tracks[name]
  const onChange = vi.fn()
  const tree = await mount(draw(onChange))
  const touch = () => trackTouch(tree.root, 'Track')

  expect(touch().drag).toMatchObject({ activeOffsetXStart: -TRACK_DRAG_START, activeOffsetXEnd: TRACK_DRAG_START, failOffsetYStart: -TRACK_DRAG_START, failOffsetYEnd: TRACK_DRAG_START })
  expect(touch().press.maxDist).toBe(TRACK_DRAG_START)
  await act(() => { touch().drag.onBegin!(); touch().drag.onFinalize!(); touch().press.onDeactivate!({ x: middle, canceled: true }) })
  expect(onChange).not.toHaveBeenCalled()

  await act(() => touch().press.onDeactivate!({ x: middle, canceled: false }))
  expect(onChange).toHaveBeenLastCalledWith(value)

  onChange.mockClear()
  await act(() => { touch().drag.onBegin!(); touch().drag.onActivate!({ x: middle }) })
  expect(onChange).toHaveBeenLastCalledWith(value)
  await act(() => tree.unmount())
})

it.each(['ruler', 'slider'] as const)('gives the %s its own gesture root, so that it moves inside a modal window too', async (name) => {
  const tree = await mount(tracks[name].draw(vi.fn()))
  const root = tree.root.findAll((node) => String(node.type) === 'GestureHandlerRootView')
  expect(root).toHaveLength(1)
  expect(trackTouch(root[0]!, 'Track').drag.enabled).toBe(true)
  await act(() => tree.unmount())
})
