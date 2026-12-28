import type { Page, Request } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import { expect, finishCreate, test } from './support'

test.setTimeout(240_000)

// WHY: a server that takes a request and never answers, as behind a lift, a train or a weak Wi-Fi. A held request gets no answer for the rest of the test, also after `revive`. With `arrives`, it reaches the real API first, so only its answer is lost: https://github.com/orbit-habits/orbit-tickets/issues/3167
async function serverThatHolds(page: Page, dead: (request: Request) => boolean, { arrives }: { arrives: boolean }) {
  let alive = false
  const held: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    if (alive || !dead(request)) return route.fallback()
    held.push(`${request.method()} ${new URL(request.url()).pathname}`)
    if (arrives) await route.fetch().catch(() => null)
    await new Promise(() => {})
  })
  return { held, revive: () => { alive = true } }
}

const NOT_A_CHANGE = /^\/(?:api\/auth\/|api\/events|monitoring|ingest)/
const isChange = (request: Request) => request.method() !== 'GET' && request.method() !== 'HEAD' && !NOT_A_CHANGE.test(new URL(request.url()).pathname)
const isLogOf = (id: string) => (request: Request) => request.method() === 'POST' && new URL(request.url()).pathname === `/api/habits/${id}/log`

async function createHabit(page: Page, title: string) {
  const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(created.ok(), await created.text()).toBe(true)
  return ((await created.json()) as { id: string }).id
}

async function logCount(page: Page, id: string) {
  const response = await page.request.get(`/api/habits/${id}/logs`)
  expect(response.ok()).toBe(true)
  const body = (await response.json()) as unknown[] | { items?: unknown[] }
  return Array.isArray(body) ? body.length : body.items?.length ?? 0
}

for (const width of [390, 1280]) {
  test(`at ${width} px a check with no answer holds no other check, and both are saved`, async ({ page, today }) => {
    await page.setViewportSize({ width, height: width > 1000 ? 800 : 740 })
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    const water = await createHabit(page, 'Water plants')
    const read = await createHabit(page, 'Read a page')
    await page.goto('/')
    await expect(today.log('Water plants').or(today.log('Read a page')).first()).toBeVisible()

    const server = await serverThatHolds(page, (request) => isChange(request) && server.held.length === 0, { arrives: true })
    const first = page.waitForRequest((request) => isChange(request))
    if (!await today.log('Water plants').isVisible()) await today.bringToFront('Water plants')
    await today.log('Water plants').click()
    await first
    await expect.poll(() => server.held.length).toBe(1)

    if (!await today.log('Read a page').isVisible()) await today.bringToFront('Read a page')
    const second = page.waitForRequest(isLogOf(read), { timeout: 1000 })
    await today.log('Read a page').click()
    await second
    await expect.poll(() => logCount(page, read), { timeout: 5000 }).toBe(1)
    expect(await logCount(page, water)).toBe(1)
  })
}

test('the Calendar opens by itself after the server works again, and Saving always ends with one habit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await createHabit(page, 'Water plants')
  const calendarServer = await serverThatHolds(page, (request) => request.method() === 'GET' && new URL(request.url()).pathname.startsWith('/api/habits/calendar-month'), { arrives: false })
  await page.goto('/calendar')
  await expect(page.getByText(en.common.longWait, { exact: true })).toBeVisible({ timeout: 15_000 })
  expect(calendarServer.held.length).toBeGreaterThan(0)
  calendarServer.revive()
  const revived = Date.now()
  await expect(page.getByText('Water plants').first()).toBeVisible({ timeout: 16_000 })
  expect(Date.now() - revived).toBeLessThanOrEqual(16_000)
  await page.unrouteAll({ behavior: 'ignoreErrors' })

  await page.goto('/')
  await page.getByRole('button', { name: en.nav.createHabit, exact: true }).or(page.getByRole('button', { name: en.habits.createManually, exact: true })).first().click()
  await page.getByRole('textbox', { name: en.habits.flow.what.label, exact: true }).fill('stretch every day')
  await page.getByRole('button', { name: en.habits.flow.continue, exact: true }).click()
  await finishCreate(page, en, en.habits.createHabit)
  const createServer = await serverThatHolds(page, (request) => request.method() === 'POST' && ('next-action' in request.headers() || new URL(request.url()).pathname === '/api/habits'), { arrives: true })
  await page.getByRole('button', { name: en.habits.createHabit, exact: true }).click()
  await expect(page.getByRole('heading', { name: en.habits.flow.saved })).toBeVisible()
  const pressed = Date.now()
  const close = page.getByRole('button', { name: en.habits.flow.close, exact: true })
  await expect(close).toBeVisible({ timeout: 6000 })
  expect(Date.now() - pressed).toBeLessThanOrEqual(6000)
  await expect.poll(() => createServer.held.length).toBe(1)
  await close.click()
  await expect(page.getByRole('button', { name: en.habits.createHabit, exact: true })).toBeVisible()
  await expect(page.getByText(en.habits.form.saveUncertain, { exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('stretch').first()).toBeVisible()

  createServer.revive()
  await page.getByRole('button', { name: en.habits.createHabit, exact: true }).click()
  await expect(page.getByRole('button', { name: en.result.seeToday, exact: true })).toBeVisible({ timeout: 15_000 })
  const habits = (await (await page.request.get('/api/habits?pageSize=50')).json()) as { items: { title: string }[] }
  expect(habits.items.filter((habit) => habit.title.toLowerCase().startsWith('stretch'))).toHaveLength(1)
})
