import { afterEach, expect, it, vi } from 'vitest'
import type {} from '@/__tests__/support/chromium'
import { menuContentImportDuration, paletteDialogTransform, undelayedImportDuration } from '@/__tests__/support/lazy-import-duration'

afterEach(() => {
  vi.useRealTimers()
})

it('delays the palette dialog import past the findBy budget in the chromium project', () => {
  expect(paletteDialogTransform()).toBe('await (await import("node:timers/promises")).setTimeout(1500); export {}')
})

it('delays the lazy menu content import past the findBy budget in the chromium project', async () => {
  expect(await menuContentImportDuration()).toBeGreaterThanOrEqual(1400)
})

it('keeps the delay under vi.useFakeTimers in the chromium project', async () => {
  vi.useFakeTimers()
  expect(await menuContentImportDuration()).toBeGreaterThanOrEqual(1400)
})

it('leaves a component outside the lazy list undelayed in the chromium project', async () => {
  expect(await undelayedImportDuration()).toBeLessThan(1400)
})
