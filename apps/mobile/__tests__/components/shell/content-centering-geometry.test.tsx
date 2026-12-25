import React from 'react'
import { act, create } from 'react-test-renderer'
import { View } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { __setScrollToImpl, __setWindowDimensions } from '@/test-mocks/react-native'
import { HabitCreateFrame } from '@/components/habits/habit-create-frame'
import { Shell412 } from '@/components/shell/shell-412'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'

const safeArea = vi.hoisted(() => ({ top: 0, bottom: 0 }))
vi.mock('react-native-safe-area-context', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-native-safe-area-context')>(),
  useSafeAreaInsets: () => ({ ...safeArea, left: 0, right: 0 }),
}))

const windows = [320, 360, 412, 480, 740, 840, 1100, 1352, 1440].map((width) => ({ width, height: 915 }))
  .concat([{ width: 1200, height: 1600 }, { width: 1600, height: 1200 }])
afterEach(() => {
  __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
  __setScrollToImpl(() => {})
  safeArea.top = 0
  safeArea.bottom = 0
})

it.each([412, 480, 740, 840, 841, 1100, 1101])('places the create column on whole points, centred, at %ipx', async (width) => {
  const viewport = { width, height: 915 }
  __setWindowDimensions({ ...viewport, scale: 1, fontScale: 1 })
  let tree!: GeometryTree
  await act(() => { tree = create(<HabitCreateFrame presentation="screen" leaving={false} onBackPress={() => undefined}>
    <View testID="form" style={{ height: 100 }} />
  </HabitCreateFrame>) })
  try {
    const boxes = measureSafeArea(tree.toJSON(), host => host.props.testID, viewport)
    const column = boxes.get('form')!
    expect(Number.isInteger(column.left)).toBe(true)
    expect(Math.abs(column.left + column.width / 2 - width / 2)).toBeLessThanOrEqual(0.5)
  } finally { await act(() => tree.unmount()) }
})

it.each(windows)('centres the shell content column on whole points at $width by $height', async (viewport) => {
  __setWindowDimensions({ ...viewport, scale: 1, fontScale: 1 })
  let tree!: GeometryTree
  await act(() => { tree = create(<Shell412 nav={false}><View testID="page" style={{ height: 100 }} /></Shell412>) })
  try {
    const column = measureSafeArea(tree.toJSON(), host => host.props.testID, viewport).get('page')!
    expect(Number.isInteger(column.left)).toBe(true)
    expect(Math.abs(column.left + column.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(0.5)
    expect(column.width).toBeLessThanOrEqual(viewport.width)
  } finally { await act(() => tree.unmount()) }
})
