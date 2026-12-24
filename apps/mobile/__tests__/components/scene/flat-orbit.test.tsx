import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SceneHost, SceneHostContext } from '@/components/scene'
import { createDirector, type SceneRun } from '@/components/scene/scene-director'
import { __emitKeyboardEvent } from '../../../test-mocks/react-native'

const box = { left: 0, top: 0, width: 360, height: 640 }
const title = { left: 26, top: 200, width: 280, height: 40 }
const run: SceneRun = { spec: { act: 'perch', options: { target: 'title' } }, mode: 'dark', paper: 'dark', talk: true, layer: 'page', measure: (name) => (name === 'title' ? title : null) }

let tree: ReactTestRenderer | null = null
beforeEach(() => { vi.useFakeTimers() })
afterEach(async () => {
  await act(() => { tree?.unmount() })
  tree = null
  vi.useRealTimers()
})

function watch() {
  const seats: unknown[] = []
  const places: unknown[] = []
  const director = createDirector({ boxInWindow: () => box, show: () => {}, place: (rect) => places.push(rect), flat: (seat) => seats.push(seat) })
  return { seats, places, director }
}

it('shows the flat Orbit on its seat when the phone gives no drawing surface', () => {
  const { seats, places, director } = watch()
  director.show({}, run)
  expect(seats).toEqual([])
  vi.advanceTimersByTime(1000)
  expect(seats).toHaveLength(1)
  const seat = seats[0] as { x: number; y: number }
  expect(seat.y).toBeLessThan(title.top + title.height)
  expect(seat.x).toBeGreaterThan(0)
  expect(places.at(-1)).toMatchObject({ width: expect.any(Number) })
  director.dispose()
  expect(seats.at(-1)).toBeNull()
})

it('shows it at once when the phone refuses to draw in 3D', () => {
  const { seats, director } = watch()
  director.show({}, run)
  director.attach({ getError: () => 0 } as never)
  expect(seats).toHaveLength(1)
  expect(seats[0]).not.toBeNull()
  director.dispose()
})

it.each([
  { front: 'a celebration over the conversation', talking: true, open: ['page', 'conversation', 'over'], seen: 'over' },
  { front: 'a sheet, also when the page under it asks again', talking: false, open: ['page', 'over', 'page'], seen: 'over' },
  { front: 'the conversation over its page', talking: true, open: ['conversation', 'page'], seen: 'conversation' },
  { front: 'the page, while the conversation goes away', talking: false, open: ['page', 'conversation'], seen: 'page' },
] as const)('plays the scene of $front', ({ talking, open, seen }) => {
  const { director } = watch()
  const asked: string[] = []
  director.attach({ getError: () => 0 } as never)
  director.setTalking(talking)
  for (const layer of open) director.show({}, { ...run, layer, measure: (name) => { asked.push(layer); return run.measure(name) } })
  asked.length = 0
  vi.advanceTimersByTime(200)
  director.moved()
  expect(new Set(asked)).toEqual(new Set([seen]))
  director.dispose()
})

it('draws Orbit above the page, with its planet in the middle of the seat', async () => {
  const seat = { x: 200, y: 120, radius: 40 }
  const { FlatOrbit } = await import('@/components/scene/flat-orbit')
  await act(() => { tree = create(<SceneHost><FlatOrbit {...seat} mode="dark" /></SceneHost>) })
  const [flat] = tree!.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'orbit-flat')
  const style = StyleSheet.flatten(flat!.props.style) as { left: number; top: number; transform: { scale: number }[] }
  const mascot = tree!.root.findAll((node) => node.props.testID === 'orbit-mascot')[0]!.props as { width: number; height: number }
  expect(style.left + mascot.width / 2).toBeCloseTo(seat.x)
  expect(style.top + mascot.height / 2).toBeCloseTo(seat.y)
  expect(style.transform[0]!.scale).toBeGreaterThan(1)
})

it('goes with its title when the keyboard opens, before the page tells its new layout', async () => {
  let top = 400
  const page = { ...run, measure: (name: string) => (name === 'title' ? { ...title, top } : null) }
  const owner = {}
  function Page() {
    const host = React.useContext(SceneHostContext)
    React.useEffect(() => { host?.show(owner, page) }, [host])
    return null
  }
  await act(() => { tree = create(<SceneHost><Page /></SceneHost>) })
  await act(() => { vi.advanceTimersByTime(1000) })
  const flatTop = () => (StyleSheet.flatten(tree!.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'orbit-flat')[0]!.props.style) as { top: number }).top
  const before = flatTop()
  top = 200
  await act(() => { __emitKeyboardEvent('keyboardDidShow'); vi.advanceTimersByTime(0) })
  expect(before - flatTop()).toBeCloseTo(200)
  await act(() => { __emitKeyboardEvent('keyboardDidHide') })
})

it('leaves nothing of the last page on the surface when the next page starts', async () => {
  const calls: string[] = []
  const size: Record<string, unknown> = { drawingBufferWidth: 360, drawingBufferHeight: 640 }
  const gl = new Proxy(size, {
    get: (own, name: string) => {
      if (name in own) return own[name]
      if (name === 'getExtension' || name === 'isContextLost') return () => null
      if (name === name.toUpperCase()) return name
      return () => { calls.push(name); return {} }
    },
  })
  const { director } = watch()
  director.attach(gl as never)
  director.show({}, run)
  await vi.advanceTimersByTimeAsync(200)
  expect(calls).toContain('drawElements')
  calls.length = 0
  director.show({}, { ...run, spec: { act: 'done', options: {} } })
  expect(calls.filter((name) => /^(clear|draw|endFrame)/.test(name))).toEqual(['clear', 'endFrameEXP'])
  director.dispose()
})
