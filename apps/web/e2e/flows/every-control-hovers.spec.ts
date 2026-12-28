import type { Page } from '@playwright/test'
import { expect, test, WORDS } from './support'
import { hoverFaults } from './hover-sweep'

// WHY: the orange fill steps to its own hover token, 1.12:1 from rest, so the 1.2:1 step of a pill does not hold it. https://atlassian.design/foundations/color
const ORANGE_FILLS = [[196, 83, 15, 1], [255, 255, 255, 1]]
const words = WORDS.en

async function seed(page: Page, theme: 'dark' | 'light') {
  expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: theme } })).ok()).toBe(true)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const dueDate = new Date().toLocaleDateString('en-CA')
  const ids: string[] = []
  for (const title of ['Drink water', 'Read a book', 'Stretch', 'Walk outside']) {
    const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate } })
    expect(created.ok()).toBe(true)
    ids.push(((await created.json()) as { id: string }).id)
  }
  expect((await page.request.post(`/api/habits/${ids[3]}/log`, { data: {} })).ok()).toBe(true)
  expect((await page.request.post('/api/goals', { data: { title: 'Run a 10k', targetValue: 10, unit: 'km' } })).ok()).toBe(true)
}

async function open(page: Page, path: string, view?: string) {
  await page.goto(path)
  await expect(page.locator('h1, h2, [data-flow-screen]').filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-page-skeleton], [aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 })
  if (view) await page.getByRole('radio', { name: view, exact: true }).click()
  await page.evaluate(() => document.fonts.ready)
  // WHY: the rays of the sun and the moons of the day enter in under 1 s, and a picture taken during an entrance would differ by itself. https://playwright.dev/docs/api/class-page#page-wait-for-timeout
  await page.waitForTimeout(1500)
}

const PLACES = [
  { place: 'Today', path: '/' },
  { place: 'All', path: '/', view: words.habits.viewAll },
  { place: 'General', path: '/', view: words.habits.viewGeneral },
  { place: 'Calendar', path: '/calendar' },
  { place: 'Progress', path: '/progress' },
  { place: 'Streak', path: '/progress/streak' },
  { place: 'Goals', path: '/progress/goals' },
  { place: 'Profile', path: '/profile' },
  { place: 'New habit', path: '/habits/new' },
]

for (const theme of ['dark', 'light'] as const) {
  test.describe(`with a mouse at 1440 by 900 in ${theme}`, () => {
    test.use({ viewport: { width: 1440, height: 900 } })

    for (const { place, path, view } of PLACES) {
      test(`each control of ${place} answers under the pointer, stays in its place, steps its fill by 1.2:1 and keeps its words at 4.5:1`, async ({ page }) => {
        test.setTimeout(300_000)
        await seed(page, theme)
        await open(page, path, view)
        const { faults, controls } = await hoverFaults(page, place, ORANGE_FILLS)
        expect(controls, `controls of ${place}`).toBeGreaterThan(8)
        expect(faults).toEqual([])
      })
    }

    test('the open menu of the habit in front is one clean circle', async ({ page }) => {
      await seed(page, theme)
      await open(page, '/')
      const more = page.locator('.k-moon.k-on .k-acts').getByRole('button', { name: words.habits.actions.more, exact: true })
      await more.click()
      await expect(page.getByRole('menu')).toBeVisible()
      await expect(more).toHaveAttribute('data-state', 'open')
      expect(await more.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      expect(await more.locator('span').first().evaluate((element) => getComputedStyle(element).borderRadius)).toBe('50%')
    })
  })
}

test.describe('on a phone browser', () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true })

  test('the open menu of the habit in front is one clean circle, the fill of a row of its sheet keeps 12 from its icon, and a tap leaves no hover behind', async ({ page }) => {
    await seed(page, 'dark')
    await open(page, '/')
    expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(false)

    const next = page.getByRole('button', { name: words.dates.nextDay, exact: true })
    const look = () => next.evaluate((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color].join())
    const before = await look()
    await next.tap()
    await page.waitForTimeout(450)
    expect(await look()).toBe(before)
    await page.getByRole('button', { name: words.dates.previousDay, exact: true }).tap()

    const more = page.locator('.k-moon.k-on .k-acts button[data-menu-trigger]')
    await more.tap()
    const sheet = page.locator('.orbit-sheet-panel')
    await expect(sheet.locator('.orbit-menu-item').first()).toBeVisible()
    await expect(more).toHaveAttribute('data-state', 'open')
    expect(await more.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)')

    const rows = await sheet.locator('.orbit-menu-item').evaluateAll((items) => items.map((item) => {
      const box = item.getBoundingClientRect()
      const icon = item.querySelector('svg')!.getBoundingClientRect()
      const words = item.querySelector('.orbit-menu-content')!.getBoundingClientRect()
      return { name: item.textContent!.trim(), start: Math.round(icon.left - box.left), end: Math.round(box.right - Math.max(icon.right, words.right)), icon: Math.round(icon.left) }
    }))
    const title = await sheet.getByRole('heading').first().evaluate((element) => Math.round(element.getBoundingClientRect().left))
    for (const row of rows) {
      expect(row.start, `${row.name} from the start of its fill`).toBeGreaterThanOrEqual(12)
      expect(row.end, `${row.name} from the end of its fill`).toBeGreaterThanOrEqual(12)
    }
    expect(Math.min(...rows.map((row) => row.icon)), 'the first column on the margin of the sheet').toBe(title)
  })
})
