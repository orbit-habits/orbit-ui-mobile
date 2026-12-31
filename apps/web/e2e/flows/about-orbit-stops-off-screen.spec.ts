import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 }, launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } })

test('About stops drawing Orbit out of view and resumes when it returns', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/mascot-motion', { data: { enabled: true } })).ok()).toBe(true)
  await page.addInitScript(() => {
    const counted = window as unknown as { pictures: number }
    counted.pictures = 0
    const clear = WebGL2RenderingContext.prototype.clear
    WebGL2RenderingContext.prototype.clear = function (mask: number) {
      counted.pictures += 1
      clear.call(this, mask)
    }
  })
  const pictures = () => page.evaluate(() => (window as unknown as { pictures: number }).pictures)
  await page.goto('/about')
  await expect(page.getByTestId('about-destinations')).toBeVisible()
  await expect(page.locator('[data-scene-layer] canvas[style*="opacity: 1"]')).toBeVisible({ timeout: 60_000 })
  const start = await pictures()
  await expect.poll(async () => (await pictures()) - start).toBeGreaterThan(10)
  const scroller = page.locator('[data-shell-scroller]')
  await page.mouse.move(180, 400)
  await page.mouse.wheel(0, 5000)
  await expect.poll(() => scroller.evaluate((area) => area.scrollTop + area.clientHeight >= area.scrollHeight - 1)).toBe(true)
  const header = (await page.locator('[data-screen] .k-top').first().boundingBox())!
  const orbit = (await page.locator('.k-orbit-touch').boundingBox())!
  expect(orbit.y + orbit.height).toBeLessThanOrEqual(header.y + header.height + 1)
  await page.waitForTimeout(3000)
  const before = await pictures()
  await page.waitForTimeout(2000)
  expect((await pictures()) - before).toBe(0)
  await page.mouse.wheel(0, -5000)
  await expect.poll(() => scroller.evaluate((area) => area.scrollTop)).toBe(0)
  await expect.poll(async () => (await pictures()) - before).toBeGreaterThan(10)
})
