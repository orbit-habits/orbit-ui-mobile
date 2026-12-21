import en from '@orbit/shared/i18n/en.json'
import { motionLayerTiming } from '@orbit/shared/theme'
import { createSmokeHabit } from '../support/smoke-adapters'
import { expect, test } from './support'

test('a person creates a daily habit and sees it on Today after a reload', async ({ page }) => {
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
        const step = answer.closest<HTMLElement>('[data-step-duration]')!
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
  expect(frames[0]!.left, 'the first frame is the start of the motion').toBeGreaterThan(final.left)
  expect(frames[0]!.opacity).toBeLessThan(1)
})

test('Today loads the code of the create form when a person reaches for the plus, not before', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  const scripts: string[] = []
  page.on('request', (request) => { if (request.resourceType() === 'script') scripts.push(request.url()) })
  await page.goto('/')
  const plus = page.getByRole('button', { name: en.nav.createHabit, exact: true })
  await expect(plus).toBeVisible()

  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(6_000)
  await page.waitForLoadState('networkidle')
  const beforeReaching = scripts.length

  await plus.hover()
  await expect.poll(() => scripts.length, { message: 'script requests after the pointer reaches the plus' }).toBeGreaterThan(beforeReaching)

  await plus.click()
  await expect(page.getByRole('textbox', { name: en.habits.flow.what.label, exact: true })).toBeVisible()
})
