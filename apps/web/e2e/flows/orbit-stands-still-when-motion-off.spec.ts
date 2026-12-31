import type { Page } from '@playwright/test'
import { expect, test } from './support'

// WHY: headless Chrome draws WebGL in software unless it may use the graphics chip, and then the app shows the flat Orbit. https://developer.chrome.com/docs/chromium/headless
test.use({ viewport: { width: 360, height: 640 }, launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } })

const PAGES = ['/', '/calendar', '/progress', '/profile', '/profile/preferences']

async function countClearCalls(page: Page) {
  await page.addInitScript(() => {
    const own = WebGL2RenderingContext.prototype.clear
    const counted = window as unknown as { pictures: number }
    counted.pictures = 0
    WebGL2RenderingContext.prototype.clear = function (this: WebGL2RenderingContext, mask: number) {
      counted.pictures += 1
      own.call(this, mask)
    }
  })
}
const picturesSoFar = (page: Page) => page.evaluate(() => (window as unknown as { pictures: number }).pictures)

async function picturesInTwoSecondsAfterRest(page: Page) {
  await page.waitForTimeout(3000)
  const before = await picturesSoFar(page)
  await page.waitForTimeout(2000)
  return (await picturesSoFar(page)) - before
}

async function waitForOrbitAndTellIfIn3D(page: Page) {
  const scene = page.locator('[data-scene-layer] canvas')
  const flat = page.locator('[data-scene-layer] .k-scene-flat')
  await expect(scene.or(flat).first()).toBeVisible({ timeout: 20_000 })
  await expect.poll(async () => (await flat.count()) > 0 || (await scene.evaluate((canvas) => canvas.style.opacity)) === '1', { timeout: 20_000 }).toBe(true)
  return (await flat.count()) === 0
}

test('Orbit stands still on each page when its motion is off, moves again at once when it is on, and draws nothing scrolled out of view', async ({ page, today }) => {
  test.setTimeout(240_000)
  const words = today.words.profile.sentence
  const change = (value: string) => page.getByRole('button', { name: words.change.replace('{value}', value), exact: true })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/mascot-motion', { data: { enabled: true } })).ok()).toBe(true)
  const created = await page.request.post('/api/habits', { data: { title: 'Read a page', frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  await countClearCalls(page)

  await page.goto('/profile/preferences')
  const drawn = await waitForOrbitAndTellIfIn3D(page)
  if (!drawn) {
    await change(words.motionOn).click()
    await expect(change(words.motionOff)).toBeVisible()
    await expect(page.locator('[data-scene-layer] .k-scene-flat')).toBeVisible()
    return
  }
  expect(await picturesInTwoSecondsAfterRest(page), 'Orbit moves while its motion is on').toBeGreaterThan(10)

  await change(words.motionOn).click()
  await expect(change(words.motionOff)).toBeVisible()
  expect(await picturesInTwoSecondsAfterRest(page), 'Preferences stands still at once').toBe(0)

  for (const path of PAGES) {
    await page.goto(path)
    await waitForOrbitAndTellIfIn3D(page)
    expect(await picturesInTwoSecondsAfterRest(page), `${path} stands still with the motion off`).toBe(0)
  }

  await change(words.motionOff).click()
  await expect(change(words.motionOn)).toBeVisible()
  expect(await picturesInTwoSecondsAfterRest(page), 'Orbit moves again at once, with no reload').toBeGreaterThan(10)

  for (const path of ['/about', `/habits/${id}`]) {
    await page.goto(path)
    await waitForOrbitAndTellIfIn3D(page)
    expect(await picturesInTwoSecondsAfterRest(page), `${path} moves at the top`).toBeGreaterThan(10)
    const scroller = page.locator('[data-shell-scroller]')
    await page.mouse.move(180, 400)
    await page.mouse.wheel(0, 5000)
    await expect.poll(() => scroller.evaluate((area) => area.scrollTop + area.clientHeight >= area.scrollHeight - 1)).toBe(true)
    if (path === '/about') {
      const header = page.locator('[data-screen] .k-top').first()
      const cut = await header.evaluate((bar) => bar.getBoundingClientRect().bottom)
      await expect.poll(() => page.locator('.k-orbit-touch').evaluate((orbit) => orbit.getBoundingClientRect().bottom)).toBeLessThanOrEqual(cut)
      await page.waitForTimeout(1000)
      const hidden = await picturesSoFar(page)
      await page.waitForTimeout(2000)
      const rested = await picturesSoFar(page)
      await page.waitForTimeout(2000)
      expect((await picturesSoFar(page)) - rested, 'About draws nothing after three seconds at rest').toBe(0)
      expect(rested - hidden, 'About stops drawing even while Orbit reacts to the pointer').toBe(0)
    } else {
      expect(await picturesInTwoSecondsAfterRest(page), `${path} draws nothing with Orbit scrolled out of view`).toBe(0)
    }
    const before = await picturesSoFar(page)
    await page.mouse.move(180, 400)
    await page.mouse.wheel(0, -5000)
    await expect.poll(() => scroller.evaluate((area) => area.scrollTop)).toBe(0)
    await expect.poll(async () => (await picturesSoFar(page)) - before, { message: `${path} draws Orbit again after the scroll back` }).toBeGreaterThan(10)
  }
})
