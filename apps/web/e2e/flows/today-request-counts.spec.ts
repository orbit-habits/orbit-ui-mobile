import type { Page, Request } from '@playwright/test'
import { formatAPIDateInTimeZone } from '@orbit/shared/utils'
import { expect, test, todayOf } from './support'

test.use({ person: 'pro', viewport: { width: 390, height: 844 } })

interface CapturedApiRequest {
  method: string
  path: string
  isAction: boolean
  postData: string
}

function isApiOrActionRequest(request: Request): CapturedApiRequest | null {
  const url = new URL(request.url())
  const isAction = request.method() === 'POST' && 'next-action' in request.headers()
  if (!isAction && !url.pathname.startsWith('/api/')) return null
  return {
    method: request.method(),
    path: `${url.pathname}${url.search}`,
    isAction,
    postData: isAction ? request.postData() ?? '' : '',
  }
}

function trackApiRequests(page: Page): CapturedApiRequest[] {
  const captured: CapturedApiRequest[] = []
  page.on('request', (request) => {
    const entry = isApiOrActionRequest(request)
    if (entry) captured.push(entry)
  })
  return captured
}

function describeRequests(entries: CapturedApiRequest[]): string {
  return entries.map((entry) => `${entry.method} ${entry.path}${entry.isAction ? ` ${entry.postData.slice(0, 80)}` : ''}`).join('\n')
}

async function clearThemeCookie(page: Page) {
  const kept = (await page.context().cookies()).filter((cookie) => cookie.name !== 'orbit_theme_mode')
  await page.context().clearCookies()
  await page.context().addCookies(kept)
}

test('a new account saves its theme once, reuses server Today data, skips own-event refetches, and syncs a second window', async ({ page, today }) => {
  test.setTimeout(180_000)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const todayDate = formatAPIDateInTimeZone(new Date(), timeZone)

  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: null } })).ok()).toBe(true)
  for (const title of ['Drink water', 'Read ten pages']) {
    expect((await page.request.post('/api/habits', {
      data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 },
    })).ok()).toBe(true)
  }
  await clearThemeCookie(page)

  const openRequests = trackApiRequests(page)
  await page.goto('/')
  await expect(today.log('Drink water')).toBeVisible()
  await page.waitForTimeout(14_000)

  const themeRequests = openRequests.filter((entry) => entry.isAction && entry.postData.includes('"themePreference"'))
  expect(themeRequests).toHaveLength(1)

  const secondPage = await page.context().newPage()
  const secondToday = todayOf(secondPage, 'en')
  const secondOpenRequests = trackApiRequests(secondPage)
  const secondStreamReady = secondPage.waitForResponse((response) =>
    response.url().includes('/api/events?') && response.status() === 200,
  )
  await secondPage.goto('/')
  await expect(secondToday.log('Drink water')).toBeVisible()
  await secondStreamReady
  await secondPage.waitForTimeout(3_000)

  const secondProfileReads = secondOpenRequests.filter((entry) => !entry.isAction && entry.path === '/api/profile')
  const secondTodayListReads = secondOpenRequests.filter(
    (entry) => !entry.isAction && entry.path.startsWith('/api/habits?') && entry.path.includes(`dateFrom=${todayDate}`),
  )
  expect(secondProfileReads).toHaveLength(0)
  expect(secondTodayListReads).toHaveLength(0)

  const beforeCheckCount = openRequests.length
  const checkSaved = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && /^\/api\/habits\/[^/]+\/log$/.test(new URL(request.url()).pathname)
  })
  await today.log('Drink water').click()
  expect((await checkSaved).ok()).toBe(true)
  await page.waitForTimeout(2_000)

  const checkRequests = openRequests.slice(beforeCheckCount)
  expect(checkRequests.length, describeRequests(checkRequests)).toBeLessThanOrEqual(4)
  await expect(secondToday.log('Drink water')).toHaveCount(0)
  await secondPage.getByRole('button', { name: secondToday.words.habits.listOptions, exact: true }).click()
  await secondPage.getByRole('menuitemcheckbox', { name: secondToday.words.habits.showCompletedMenu, exact: true }).click()
  await expect(secondToday.unlog('Drink water')).toBeVisible()
  await secondPage.close()
})

test('an account with 411 habits opens Today in at most 12 API requests and logs one check in at most 7', async ({ page, today }) => {
  test.setTimeout(180_000)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const todayDate = formatAPIDateInTimeZone(new Date(), timeZone)

  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: 'dark' } })).ok()).toBe(true)

  const totalHabits = 411
  for (let start = 0; start < totalHabits; start += 100) {
    const size = Math.min(100, totalHabits - start)
    const habits = Array.from({ length: size }, (_, offset) => ({
      title: `Habit ${String(start + offset + 1).padStart(3, '0')}`,
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      dueDate: todayDate,
    }))
    const created = await page.request.post('/api/habits/bulk', { data: { habits } })
    expect(created.ok(), `bulk create ${start}: ${created.status()}`).toBe(true)
  }

  const requests = trackApiRequests(page)
  const streamReady = page.waitForResponse((response) =>
    response.url().includes('/api/events?') && response.status() === 200,
  )
  await page.goto('/')
  await expect(today.log('Habit 001')).toBeVisible({ timeout: 30_000 })
  await streamReady
  await page.waitForTimeout(3_000)

  expect(requests.length, describeRequests(requests)).toBeLessThanOrEqual(12)

  const beforeCheckCount = requests.length
  const checkSaved = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && /^\/api\/habits\/[^/]+\/log$/.test(new URL(request.url()).pathname)
  })
  await today.log('Habit 001').click()
  expect((await checkSaved).ok()).toBe(true)
  await page.waitForTimeout(2_000)

  const checkRequests = requests.slice(beforeCheckCount)
  expect(checkRequests.length, describeRequests(checkRequests)).toBeLessThanOrEqual(7)
})
