import type { Locator } from '@playwright/test'
import { expect, test } from './support'

const PERSON_REACTION_MS = 300
const SLOW_LOAD_MS = 1500
const UNCACHED_VISITS = [
  { from: '/profile', name: 'Today', path: '/', move: 'Tab' },
  { from: '/', name: 'Calendar', path: '/calendar', move: 'Tab' },
  { from: '/', name: 'Progress', path: '/progress', move: 'Tab' },
  { from: '/', name: 'Profile', path: '/profile', move: 'Shift+Tab' },
]

const isOwnedByReact = (link: Locator) => link.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps')))

test('a tab leads keyboard focus to the page heading, unless the person moves it while the page loads', async ({ page }) => {
  test.slow()
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  let held = Promise.resolve()
  await page.route('**/*', async (route) => {
    const headers = route.request().headers()
    if (headers.rsc && !headers['next-router-prefetch']) await held
    await route.continue()
  })
  const tabs = page.getByRole('navigation').getByRole('link')
  const focused = page.locator(':focus')

  async function openSlowly({ from, name, path }: (typeof UNCACHED_VISITS)[number], whileLoading?: () => Promise<void>) {
    await page.goto(from)
    const tab = tabs.and(page.getByLabel(name, { exact: true }))
    await expect.poll(() => isOwnedByReact(tab)).toBe(true)
    let release = () => {}
    held = new Promise((resolve) => { release = resolve })
    await tab.press('Enter')
    await page.waitForTimeout(PERSON_REACTION_MS)
    await whileLoading?.()
    await page.waitForTimeout(SLOW_LOAD_MS)
    release()
    await expect(page).toHaveURL((url) => url.pathname === path)
    await expect(page.locator('[data-route-loading]')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeAttached()
  }

  for (const visit of UNCACHED_VISITS) {
    await openSlowly(visit)
    await expect(page.getByRole('heading', { level: 1, name: visit.name, exact: true })).toBeFocused()
  }

  for (const visit of UNCACHED_VISITS) {
    let chosen = ''
    await openSlowly(visit, async () => {
      await page.keyboard.press(visit.move)
      chosen = (await focused.getAttribute('aria-label')) ?? ''
      expect(chosen).not.toBe(visit.name)
    })
    await page.waitForTimeout(500)
    await expect(focused).toHaveAttribute('aria-label', chosen)
  }
})
