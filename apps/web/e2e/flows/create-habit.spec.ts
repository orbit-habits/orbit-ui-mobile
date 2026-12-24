import en from '@orbit/shared/i18n/en.json'
import { motionLayerTiming } from '@orbit/shared/theme'
import { createSmokeHabit } from '../support/smoke-adapters'
import { expect, test } from './support'

// WHY: the first press must feel instant. 2 s leaves room for the compile of a route in the development app and stays far below a visible wait on a built app. https://web.dev/articles/inp
const CREATE_OPENS_MS = 2_000

test('a person creates a daily habit and sees it on Today after a reload', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await createSmokeHabit(page, 'Read ten pages')
  await page.goto('/')
  await expect(page.getByText('Read ten pages').first()).toBeVisible()
})

test('the answers of the next question are under the finger from the first frame after Continue', async ({ page }) => {
  await page.goto('/habits/new')
  await page.getByRole('textbox', { name: en.habits.flow.what.label, exact: true }).fill('Read')

  const recording = page.evaluate((question) => new Promise<{ left: number; opacity: number }[]>((resolve) => {
    const frames: { left: number; opacity: number }[] = []
    const record = () => {
      const answer = document.querySelector<HTMLElement>(`fieldset[aria-label="${question}"] button`)
      if (answer) {
        const step = answer.closest<HTMLElement>('section')!
        frames.push({ left: answer.getBoundingClientRect().left, opacity: Number(getComputedStyle(step).opacity) })
      }
      if (frames.length < 60) requestAnimationFrame(record)
      else resolve(frames)
    }
    requestAnimationFrame(record)
  }), en.habits.flow.when.question)
  await page.getByRole('button', { name: en.habits.flow.continue, exact: true }).click()
  const frames = await recording

  const final = frames.at(-1)!
  expect(final.opacity).toBe(1)
  const farthest = Math.max(...frames.map((frame) => Math.abs(frame.left - final.left)))
  expect(farthest, 'distance of an answer from its final place, in px').toBeLessThanOrEqual(motionLayerTiming.routeShift)
  expect(frames.length, 'the answers are there from the first frame').toBe(60)
  expect(Math.min(...frames.map((frame) => frame.opacity)), 'no frame shows the answers faded').toBe(1)
})

test('Today loads the code of the create form when a person reaches for the plus, and the first press opens the page with no wait', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  await page.request.get('/habits/new')
  const scripts: string[] = []
  page.on('request', (request) => { if (request.resourceType() === 'script') scripts.push(request.url()) })
  await page.goto('/')
  const plus = page.getByRole('button', { name: en.nav.createHabit, exact: true })
  await expect(plus).toBeVisible()

  await page.waitForTimeout(6_000)
  const beforeReaching = scripts.length

  await plus.hover()
  await expect.poll(() => scripts.length, { message: 'script requests after the pointer reaches the plus' }).toBeGreaterThan(beforeReaching)
  let loaded = -1
  await expect.poll(async () => {
    const settled = scripts.length === loaded
    loaded = scripts.length
    await page.waitForTimeout(500)
    return settled
  }, { message: 'the form code finishes loading before the press' }).toBe(true)

  const pressedAt = Date.now()
  await plus.click()
  await expect(page.getByRole('textbox', { name: en.habits.flow.what.label, exact: true })).toBeVisible({ timeout: CREATE_OPENS_MS })
  expect(Date.now() - pressedAt, 'ms from the press to the open page').toBeLessThanOrEqual(CREATE_OPENS_MS)
  expect(new URL(page.url()).pathname).toBe('/habits/new')
})
