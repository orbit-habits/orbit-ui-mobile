import { afterEach, expect, it, vi } from 'vitest'
import type { Locator } from '@playwright/test'
import { settledRect } from '@/e2e/layout/settled-rect'

type Box = { x: number; y: number; width: number; height: number }

function framed(boxes: Box[], frameMs = 16) {
  let frame = 0
  let now = 0
  const element = { getBoundingClientRect: () => boxes[Math.min(frame, boxes.length) - 1] }
  vi.stubGlobal('performance', { now: () => now })
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
    queueMicrotask(() => { frame += 1; now += frameMs; callback() })
    return 0
  })
  const target = { evaluate: async (read: (node: typeof element, limit: number) => unknown, limit: number) => read(element, limit) } as unknown as Locator
  return { target, frames: () => frame }
}

afterEach(() => vi.unstubAllGlobals())

it('skips the frame where the panel has the new max height and the old offset', async () => {
  const transient = { x: 100, y: 8, width: 320, height: 396.40625 }
  const settled = { x: 100, y: 8, width: 320, height: 396 }
  const { target } = framed([transient, settled, settled])
  const rect = await settledRect(target)
  expect(rect).toEqual(settled)
  expect(rect.y + rect.height).toBeLessThanOrEqual(404)
})

it('waits while the box keeps moving and resolves on the first two equal frames', async () => {
  const moving = [10, 9, 8].map((y) => ({ x: 0, y, width: 100, height: 100 }))
  const { target, frames } = framed([...moving, moving[2]!])
  expect(await settledRect(target)).toEqual(moving[2])
  expect(frames()).toBe(4)
})

it('rejects with the last box when the element never holds still', async () => {
  const drifting = Array.from({ length: 1_000 }, (_, index) => ({ x: 0, y: index, width: 1, height: 1 }))
  const { target } = framed(drifting)
  await expect(settledRect(target, 100)).rejects.toThrow(/did not hold one box for two frames within 100ms/)
})
