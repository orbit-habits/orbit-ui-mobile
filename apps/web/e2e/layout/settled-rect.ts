import type { Locator } from '@playwright/test'

export type SettledRect = { x: number; y: number; width: number; height: number }

/**
 * Resolves the bounding box of one element after it holds the same box for two consecutive animation frames.
 * This is the "stable" rule of Playwright actionability: https://playwright.dev/docs/actionability
 * A positioner writes the max height and the offset of a floating panel in separate steps, so a one-shot read can land between them.
 */
export async function settledRect(target: Locator, timeout = 5_000): Promise<SettledRect> {
  return target.evaluate((element, limit) => new Promise<SettledRect>((resolve, reject) => {
    const started = performance.now()
    let previous = ''
    const sample = () => {
      const { x, y, width, height } = element.getBoundingClientRect()
      const key = `${x}|${y}|${width}|${height}`
      if (key === previous) {
        resolve({ x, y, width, height })
        return
      }
      if (performance.now() - started > limit) {
        reject(new Error(`the element did not hold one box for two frames within ${limit}ms, last box ${key}`))
        return
      }
      previous = key
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  }), timeout)
}
