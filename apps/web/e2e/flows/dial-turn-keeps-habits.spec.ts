import { expect, test } from './support'

const HABITS = 30
const MIDDLE = 175

for (const viewport of [{ width: 1336, height: 746 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport })

    test('the habits in the middle of the dial stay in view in every frame of a turn', async ({ page }) => {
      for (let n = 1; n <= HABITS; n += 1) {
        expect((await page.request.post('/api/habits', { data: { title: `Dial habit ${n}`, emoji: n % 5 ? '🧘' : undefined, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
      }
      await page.goto('/')
      const dial = page.locator('.k-dial')
      await dial.locator('.k-moon[data-front]').waitFor({ state: 'attached' })
      await page.evaluate((middle) => {
        const dialElement = document.querySelector('.k-dial')!
        const zoom = Number(getComputedStyle(dialElement).zoom) || 1
        const seen = { frames: 0, faded: 0, fewest: Infinity, mounted: 0, run: true }
        const frame = () => {
          const hub = dialElement.querySelector('.k-hub')!.getBoundingClientRect().top
          const moons = [...dialElement.querySelectorAll('.k-moon')]
          const near = moons.filter((moon) => Math.abs((moon.getBoundingClientRect().top - hub) / zoom) < middle)
          const lit = near.filter((moon) => Number(getComputedStyle(moon).opacity) >= 0.99)
          seen.frames += 1
          seen.faded += near.length - lit.length
          seen.fewest = Math.min(seen.fewest, lit.length)
          seen.mounted = Math.max(seen.mounted, moons.length)
          if (seen.run) requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
        ;(window as unknown as { __seen: typeof seen }).__seen = seen
      }, MIDDLE)

      await dial.locator('[data-front] [data-dial-open]').focus()
      await page.keyboard.press('End')
      await page.keyboard.press('Home')
      const box = (await dial.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      for (let n = 0; n < 40; n += 1) await page.mouse.wheel(0, 100)
      await page.mouse.move(box.x + box.width * 0.6, box.y + 40)
      await page.mouse.down()
      for (let n = 1; n <= 24; n += 1) await page.mouse.move(box.x + box.width * 0.6, box.y + 40 + n * 14)
      await page.mouse.up()
      await page.waitForTimeout(800)
      expect(await dial.evaluate((element) => { const selection = getSelection()!; selection.selectAllChildren(element); const text = selection.toString(); selection.empty(); return text }), 'the text of the dial that a person can select').toBe('')

      const seen = await page.evaluate(() => { const s = (window as unknown as { __seen: { run: boolean; frames: number; faded: number; fewest: number; mounted: number } }).__seen; s.run = false; return s })
      expect(seen.frames).toBeGreaterThan(60)
      expect(seen.faded, 'frames with a faded habit in the middle').toBe(0)
      expect(seen.fewest, 'fewest habits in the middle in one frame').toBeGreaterThanOrEqual(3)
      expect(seen.mounted, 'habits that the dial draws').toBeLessThanOrEqual(19)
    })
  })
}
