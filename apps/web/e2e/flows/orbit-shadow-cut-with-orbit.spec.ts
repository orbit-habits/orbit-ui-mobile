import type { Page } from '@playwright/test'
import sharp from 'sharp'
import { expect, test } from './support'

// WHY: headless Chrome draws WebGL in software unless it may use the graphics chip, and then the app shows the flat Orbit, which has no shadow. https://developer.chrome.com/docs/chromium/headless
test.use({ viewport: { width: 360, height: 640 }, colorScheme: 'light', launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } })

const SHADE = 6
const PICTURES = 8

const drawsIn3D = (page: Page) => page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true })
  if (!gl) return false
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const chip = !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return chip
})

async function paperInkUnderHeader(page: Page) {
  const band = await page.evaluate(() => {
    const header = document.querySelector('[data-screen] .k-top')!.getBoundingClientRect()
    const title = document.querySelector('[data-testid="about-content"] [data-scene="title-line"]')!.getBoundingClientRect()
    return { top: Math.ceil(header.bottom), bottom: Math.floor(Math.min(title.top, header.bottom + 30)) }
  })
  expect(band.bottom - band.top, 'paper shows between the header and the title').toBeGreaterThan(4)
  const png = await page.screenshot()
  const { data, info } = await sharp(png).extract({ left: 0, top: band.top, width: 360, height: band.bottom - band.top }).raw().toBuffer({ resolveWithObject: true })
  const paper = [data[0]!, data[1]!, data[2]!]
  let inked = 0
  for (let k = 0; k < data.length; k += info.channels) {
    if (Math.abs(data[k]! - paper[0]!) + Math.abs(data[k + 1]! - paper[1]!) + Math.abs(data[k + 2]! - paper[2]!) > SHADE) inked += 1
  }
  return { inked, band }
}

test('on About at 360 by 640, Orbit takes its ground shadow with it when the page scrolls it away under the header', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/mascot-motion', { data: { enabled: true } })).ok()).toBe(true)
  expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: 'light' } })).ok()).toBe(true)
  await page.goto('/about')
  await expect(page.getByTestId('about-destinations')).toBeVisible({ timeout: 30_000 })
  if (await drawsIn3D(page)) {
    await expect.poll(() => page.locator('[data-scene-layer] canvas').evaluateAll((all) => all.some((canvas) => canvas.style.opacity === '1')), { timeout: 60_000 }).toBe(true)
  } else {
    await expect(page.locator('[data-scene-layer] .k-scene-flat')).toBeVisible({ timeout: 60_000 })
  }
  await page.waitForTimeout(2000)

  const scroller = page.locator('[data-shell-scroller]')
  await page.mouse.move(180, 400)
  await page.mouse.wheel(0, 1000)
  await expect.poll(() => scroller.evaluate((main) => main.scrollTop)).toBeGreaterThan(100)
  await expect.poll(() => scroller.evaluate((main) => main.scrollTop >= main.scrollHeight - main.clientHeight - 1)).toBe(true)
  await page.waitForTimeout(1000)

  const header = (await page.locator('[data-screen] .k-top').first().boundingBox())!
  const orbit = (await page.locator('.k-orbit-touch').boundingBox())!
  expect(orbit.y + orbit.height, 'Orbit is cut away above the line of the header').toBeLessThanOrEqual(header.y + header.height + 1)

  const most = { inked: 0, band: { top: 0, bottom: 0 } }
  for (let k = 0; k < PICTURES; k += 1) {
    const seen = await paperInkUnderHeader(page)
    if (seen.inked > most.inked) Object.assign(most, seen)
    await page.waitForTimeout(250)
  }
  expect(most.inked, `points of shadow between y=${most.band.top} and y=${most.band.bottom}, with Orbit cut away above them`).toBe(0)
})
