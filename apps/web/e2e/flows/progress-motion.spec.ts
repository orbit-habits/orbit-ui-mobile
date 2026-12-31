import type { Page } from '@playwright/test'
import { expect, test } from './support'

test.use({ person: 'pro', viewport: { width: 390, height: 844 } })

type Sweep = { duration: EffectTiming['duration']; delay: EffectTiming['delay']; from?: string | number | null; to?: string | number | null }

async function observeValues(page: Page) {
  await page.addInitScript(() => {
    const seen = new Set<Animation>()
    const sweeps: Sweep[] = []
    Object.assign(window, { sweeps })
    const watch = () => {
      for (const animation of document.getAnimations()) {
        const effect = animation.effect as KeyframeEffect | null
        if (!effect?.target?.matches('.k-sun path, .k-lane > i, .k-climb i, .k-track > i') || seen.has(animation)) continue
        seen.add(animation)
        const frames = effect.getKeyframes()
        const { duration, delay } = effect.getTiming()
        sweeps.push({ duration, delay, from: frames[0]?.transform, to: frames.at(-1)?.transform })
      }
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  })
}

async function read(page: Page, selector: string, count: number) {
  await expect(page.locator(selector)).toHaveCount(count)
  return page.evaluate(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    return (window as typeof window & { sweeps: Sweep[] }).sweeps.splice(0)
  })
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`only a changed goal sweeps, once, with motion set to ${reducedMotion}`, async ({ page }) => {
    test.slow()
    await page.emulateMedia({ reducedMotion })
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    const habit = await page.request.post('/api/habits', { data: { title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 } })
    expect(habit.ok()).toBe(true)
    expect((await page.request.post(`/api/habits/${(await habit.json()).id}/log`, { data: {} })).ok()).toBe(true)
    const created = await page.request.post('/api/goals', { data: { title: 'Read 12 books', targetValue: 12, unit: 'books' } })
    expect(created.ok()).toBe(true)
    const path = `/api/goals/${(await created.json()).id}/progress`
    expect((await page.request.put(path, { data: { currentValue: 3 } })).ok()).toBe(true)
    await observeValues(page)
    for (const visit of ['first', 'second']) {
      await page.goto('/progress')
      expect.soft(await read(page, '.k-sun path', 30), visit).toEqual([])
      await page.locator('a[href="/progress/goals"]').first().click()
      expect.soft(await read(page, '.k-lane > i', 1), visit).toEqual([])
      await page.getByText('Read 12 books').first().click()
      expect.soft(await read(page, '.k-climb i', 12), visit).toEqual([])
      await expect(page.locator('.k-climb .k-on')).toHaveCount(3)
      await page.goto('/progress/achievements')
      expect.soft(await read(page, '[role="progressbar"] .k-lane > i', 1), visit).toEqual([])
      await page.goto('/profile')
      expect.soft(await read(page, '[data-testid="profile-usage"] .k-lane > i', 1), visit).toEqual([])
    }
    expect((await page.request.put(path, { data: { currentValue: 9 } })).ok()).toBe(true)
    await page.goto('/progress/goals')
    const line = '[data-goal-id] .k-lane > i'
    expect(await read(page, line, 1)).toEqual(reducedMotion === 'reduce' ? [] : [
      { duration: 280, delay: 0, from: 'scaleX(0.25)', to: 'scaleX(0.75)' },
    ])
    await page.reload()
    expect(await read(page, line, 1)).toEqual([])
    const ratio = await page.locator(line).evaluate((fill) => fill.getBoundingClientRect().width / fill.parentElement!.getBoundingClientRect().width)
    expect(ratio).toBeCloseTo(0.75)
  })
}
