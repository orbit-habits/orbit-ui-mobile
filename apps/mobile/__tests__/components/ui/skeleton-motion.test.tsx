import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { skeletonPulseIterations } from '@orbit/shared/theme'
import { Skeleton } from '@/components/ui/skeleton'
import { withTimingCalls } from '@/test-mocks/react-native-reanimated'

const TestRenderer = require('react-test-renderer')
const motionPreference = vi.hoisted(() => ({ reduced: false }))

vi.mock('@/lib/motion', () => ({
  usePrefersReducedMotion: () => motionPreference.reduced,
}))

const BEAT_MS = 1600
const LAST_LINE_LAG = 12 * 0.07

describe('mobile skeleton motion', () => {
  beforeEach(() => {
    motionPreference.reduced = false
    withTimingCalls.length = 0
  })

  afterEach(() => { vi.restoreAllMocks() })

  it('runs one shared clock for four pulses plus the lag of the last line, and settles on it', () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<Skeleton variant="habit-row" label="Loading habits" />) })
    const beats = skeletonPulseIterations + LAST_LINE_LAG
    expect(withTimingCalls).toEqual([expect.objectContaining({ value: beats, config: expect.objectContaining({ duration: beats * BEAT_MS }) })])
    expect(tree.root.findByProps({ testID: 'skeleton-unit-habit-row' })).toBeTruthy()
    TestRenderer.act(() => tree.unmount())
  })

  it('gives two shapes of one page the same clock, so they never beat apart', () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<><Skeleton variant="habit-row" label="Loading habits" /><Skeleton variant="settings" label="Loading settings" /></>) })
    expect(withTimingCalls).toHaveLength(1)
    TestRenderer.act(() => tree.unmount())
  })

  it('starts again from the first beat when a new wait begins after the last one left', () => {
    for (let wait = 0; wait < 2; wait += 1) {
      let tree!: ReturnType<typeof TestRenderer.create>
      TestRenderer.act(() => { tree = TestRenderer.create(<Skeleton variant="habit-row" label="Loading habits" />) })
      TestRenderer.act(() => tree.unmount())
    }
    expect(withTimingCalls).toHaveLength(2)
  })

  it('starts no clock and holds the still tone under reduced motion', () => {
    motionPreference.reduced = true
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<Skeleton variant="settings" label="Loading settings" />) })
    expect(withTimingCalls).toHaveLength(0)
    expect(tree.root.findByProps({ testID: 'skeleton-unit-settings' })).toBeTruthy()
    TestRenderer.act(() => tree.unmount())
  })
})
