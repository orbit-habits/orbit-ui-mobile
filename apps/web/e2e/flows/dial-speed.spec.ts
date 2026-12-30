import type { Page } from '@playwright/test'
import { expect, test } from './support'

async function swipe(page: Page, duration: number, pause = 0) {
  const dial = page.locator('.k-dial[data-seats-ready]')
  const front = dial.locator('[data-front] .k-txt b')
  await expect(front).toHaveText('Chapter 1')
  const box = (await dial.boundingBox())!
  // WHY: a loaded machine changes the time between commands. Give the browser the finger's timestamps. https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchTouchEvent
  const session = await page.context().newCDPSession(page)
  const start = (Date.now() - duration - pause) / 1000
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', step: number, ms: number) =>
    session.send('Input.dispatchTouchEvent', {
      type, timestamp: start + ms / 1000,
      touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + box.width * 0.55, y: box.y + box.height * 0.7 - step * 20 }],
    })
  await touch('touchStart', 0, 0)
  for (let step = 1; step <= 6; step++) await touch('touchMove', step, duration * step / 6)
  await touch('touchEnd', 6, duration + pause)
  await session.detach()
  await expect.poll(() => front.evaluate((text) => {
    const moon = text.closest('.k-moon')!
    const hub = moon.closest('.k-dial')!.querySelector('.k-hub')!
    return Math.abs(moon.getBoundingClientRect().top - hub.getBoundingClientRect().top)
  })).toBeLessThan(0.5)
  return Number((await front.innerText()).split(' ').at(-1)) - 1
}

test('a fast swipe passes more habits than a slow drag or a swipe held before release', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  for (let n = 1; n <= 12; n++) {
    expect((await page.request.post('/api/habits', { data: { title: `Chapter ${n}`, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  }
  await page.goto('/')
  const slow = await swipe(page, 1200)
  expect(slow).toBe(3)
  await page.reload()
  expect(await swipe(page, 126, 200)).toBe(slow)
  await page.reload()
  expect(await swipe(page, 126)).toBeGreaterThan(slow)
})
