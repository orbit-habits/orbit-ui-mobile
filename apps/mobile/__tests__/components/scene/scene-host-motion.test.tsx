import React, { useContext, useEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { AccessibilityInfo } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setOrbitMotionEnabled } from '@orbit/shared/utils'
import { SceneHost, SceneHostContext } from '@/components/scene'
import type { SceneRun } from '@/components/scene/scene-director'
import { __setMeasureInWindowImpl } from '../../../test-mocks/react-native'

const title = { left: 26, top: 200, width: 280, height: 40 }
let scrolled = 0
const run: SceneRun = { spec: { act: 'perch', options: { target: 'title' } }, mode: 'dark', paper: 'dark', talk: true, layer: 'page', measure: (name) => (name === 'title' ? { ...title, top: title.top - scrolled } : null) }
let moved = () => {}

function countingSurface() {
  const count = { pictures: 0 }
  const gl = new Proxy({}, {
    get: (_, name: string) => {
      if (name === 'drawingBufferWidth') return 720
      if (name === 'drawingBufferHeight') return 1280
      if (name === 'getExtension' || name === 'isContextLost') return () => null
      if (name === name.toUpperCase()) return name
      return () => {
        if (name === 'clear') count.pictures += 1
        return name === 'getError' ? 0 : {}
      }
    },
  })
  return { gl, count }
}

function Page() {
  const host = useContext(SceneHostContext)
  useEffect(() => {
    const owner = {}
    host?.show(owner, run)
    moved = () => host?.moved()
    return () => host?.hide(owner)
  }, [host])
  return null
}

let tree: ReactTestRenderer | null = null
let reduceMotion: ((on: boolean) => void) | null = null

beforeEach(() => {
  vi.useFakeTimers()
  const listen = (_event: string, listener: (on: boolean) => void) => {
    reduceMotion = listener
    return { remove: () => {} }
  }
  vi.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(listen as unknown as typeof AccessibilityInfo.addEventListener)
})
afterEach(async () => {
  scrolled = 0
  await act(() => { tree?.unmount() })
  tree = null
  setOrbitMotionEnabled(true)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function playing() {
  const phone = [0, 0, 360, 640] as const
  __setMeasureInWindowImpl((done) => done(...phone))
  await act(() => { tree = create(<SceneHost><Page /></SceneHost>) })
  const layer = tree!.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onLayout === 'function')[0]!
  await act(() => { (layer.props.onLayout as () => void)() })
  const surface = countingSurface()
  const view = tree!.root.findAll((node) => node.props.testID === 'orbit-scene' && typeof node.props.onContextCreate === 'function')[0]!
  await act(() => { (view.props.onContextCreate as (gl: object) => void)(surface.gl) })
  const pictures = async (ms: number) => {
    const before = surface.count.pictures
    await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    return surface.count.pictures - before
  }
  await pictures(1500)
  return pictures
}

it('stands Orbit still at once when the person turns its motion off, and moves it again at once when they turn it on', async () => {
  const pictures = await playing()
  expect(await pictures(1000)).toBeGreaterThan(10)
  await act(() => { setOrbitMotionEnabled(false) })
  await pictures(100)
  expect(await pictures(2000)).toBe(0)
  await act(() => { setOrbitMotionEnabled(true) })
  expect(await pictures(1000)).toBeGreaterThan(10)
})

it('stands Orbit still with the reduced motion of the system, and the switch does not move it then', async () => {
  const pictures = await playing()
  expect(await pictures(1000)).toBeGreaterThan(10)
  await act(() => { reduceMotion!(true) })
  await pictures(100)
  expect(await pictures(2000)).toBe(0)
  await act(() => { setOrbitMotionEnabled(false) })
  await act(() => { setOrbitMotionEnabled(true) })
  expect(await pictures(2000)).toBe(0)
  await act(() => { reduceMotion!(false) })
  expect(await pictures(1000)).toBeGreaterThan(10)
})

it('starts still when the switch was off before the scene, as after a restart', async () => {
  setOrbitMotionEnabled(false)
  const pictures = await playing()
  expect(await pictures(2000)).toBe(0)
  await act(() => { setOrbitMotionEnabled(true) })
  expect(await pictures(1000)).toBeGreaterThan(10)
})

it('draws nothing while the page scrolls Orbit out of the window, and draws it again with the scroll back', async () => {
  const pictures = await playing()
  scrolled = 1200
  await act(() => { moved() })
  await pictures(2000)
  expect(await pictures(3000)).toBe(0)
  scrolled = 0
  await act(() => { moved() })
  expect(await pictures(1000)).toBeGreaterThan(10)
})
