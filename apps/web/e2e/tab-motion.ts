import type { Page } from '@playwright/test'

/** A short transition can end before the next Playwright command reaches the browser. */
export async function watchTabMotion(page: Page) {
  await page.evaluate(() => {
    const seen = new Set<string>()
    const sample = () => {
      for (const animation of document.getAnimations()) {
        const effect = animation.effect as KeyframeEffect | null
        if (effect?.pseudoElement?.startsWith('::view-transition')) seen.add(effect.pseudoElement)
        if (effect?.target?.matches('[data-route-motion], [data-shell-scroller], #orbit-main')) seen.add('page')
      }
      requestAnimationFrame(sample)
    }
    Object.assign(window, { tabMotion: seen })
    sample()
  })
  return () => page.evaluate(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    return [...(window as typeof window & { tabMotion: Set<string> }).tabMotion]
  })
}
