import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

interface QuickTab { pressed: boolean; waits: { booted: boolean; face: string; pulse: string }[] }

declare global {
  interface Window { orbitQuickTab?: QuickTab }
}

const LATE_FRAME_MS = 8000

test.use({ viewport: { width: 412, height: 915 } })

// WHY: a press on a tab before the frame in which the calendar's month first shows came before that frame's markBooted, so the next page's waiting shape blanked the bar and the create button again (Layout 9 red on main, #3114). https://html.spec.whatwg.org/multipage/webappapis.html#event-loop-processing-model
test('a press on a tab before the first page has its next frame keeps the bar and the create button while the next page waits', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.post('/api/habits', { data: { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  await page.addInitScript((lateFrameMs) => {
    const record: QuickTab = (window.orbitQuickTab = { pressed: false, waits: [] })
    const frame = window.requestAnimationFrame.bind(window)
    let late = false
    // WHY: a busy phone draws its next frame late while the tasks of a press still run, so the race comes every time. https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame
    window.requestAnimationFrame = (callback) => late ? window.setTimeout(() => frame(callback), lateFrameMs) : frame(callback)
    let waited = false
    new MutationObserver(() => {
      const waiting = document.querySelector('[data-page-skeleton]')
      if (record.pressed) {
        if (waiting) window.setTimeout(() => {
          const plus = document.querySelector('.k-plus')!
          record.waits.push({
            booted: document.documentElement.hasAttribute('data-booted'),
            face: getComputedStyle(plus.querySelector('.k-full')!).visibility,
            pulse: getComputedStyle(plus, '::after').content,
          })
        })
        return
      }
      if (waiting) { waited = true; late = true; return }
      if (!waited || location.pathname !== '/calendar') return
      record.pressed = true
      window.setTimeout(() => { late = false }, lateFrameMs)
      document.querySelector<HTMLAnchorElement>('[data-shell-tab-bar] a[href="/progress"]')!.click()
    }).observe(document, { subtree: true, childList: true })
  }, LATE_FRAME_MS)
  await page.goto('/calendar')
  await expect(page).toHaveURL(/\/progress$/, { timeout: 60_000 })
  await expect.poll(() => page.evaluate(() => window.orbitQuickTab!.waits.length), { message: 'Progress shows its waiting shape', timeout: 60_000 }).toBeGreaterThan(0)
  await expect(page.locator('[data-page-skeleton]')).toHaveCount(0, { timeout: 60_000 })
  const { pressed, waits } = await page.evaluate(() => window.orbitQuickTab!)
  expect(pressed, 'Progress was pressed as the calendar showed its month').toBe(true)
  for (const wait of waits) {
    expect(wait, 'the bar and the create button stay while Progress waits').toEqual({ booted: true, face: 'visible', pulse: 'none' })
  }
  await expect(page.getByRole('button', { name: en.nav.createHabit, exact: true })).toBeVisible()
})
