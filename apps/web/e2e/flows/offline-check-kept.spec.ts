import type { BrowserContext, Page, Request } from '@playwright/test'
import { WORDS, expect, test, todayOf } from './support'

test.setTimeout(240_000)

type Words = (typeof WORDS)['en']
type Language = keyof typeof WORDS

// WHY: the ticket measures a word under 1 second with no connection and at most 5 seconds with no answer, https://github.com/orbit-habits/orbit-tickets/issues/3160
const NOTICE_MS = 1000
const NO_ANSWER_NOTICE_MS = 5000
const SAVED_AFTER_SERVER_RETURNS_MS = 20_000

async function createHabit(page: Page, title: string) {
  const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(created.ok(), await created.text()).toBe(true)
  return ((await created.json()) as { id: string }).id
}

async function logCount(context: BrowserContext, id: string) {
  const response = await context.request.get(`/api/habits/${id}/logs`)
  expect(response.ok(), await response.text()).toBe(true)
  return ((await response.json()) as unknown[]).length
}

const plural = (text: string, count: number) => text.match(count === 1 ? /one \{([^}]*)\}/ : /other \{([^}]*)\}/)![1]!.replace('#', String(count))
const queued = (words: Words, count: number) => plural(words.common.queued, count)
const syncing = (words: Words, count: number) => plural(words.common.syncing, count)

// WHY: a habit that a fresh page finds done leaves the dial, so the count at the top of Today names it, https://github.com/orbit-habits/orbit-tickets/issues/3160
const dayCount = (page: Page, words: Words, done: number, total: number) => page.locator('b')
  .filter({ hasText: new RegExp(`^${words.habits.rowProgress.replace('{done}', String(done)).replace('{total}', String(total))}$`) })

const isLogOf = (id: string) => (request: Request) => request.method() === 'POST' && new URL(request.url()).pathname === `/api/habits/${id}/log`
const isLogsOf = (id: string) => (request: Request) => request.method() === 'GET' && new URL(request.url()).pathname === `/api/habits/${id}/logs`

// WHY: a server that takes a request and never answers, as behind a lift, a train or a weak Wi-Fi. With `arrives`, the request reaches the real API first, so only its answer is lost, https://github.com/orbit-habits/orbit-tickets/issues/3160
async function serverThatHolds(page: Page, dead: (request: Request) => boolean, { arrives }: { arrives: boolean }) {
  let alive = false
  const held: Request[] = []
  await page.route('**/api/habits/**', async (route) => {
    const request = route.request()
    if (alive || !dead(request)) return route.fallback()
    held.push(request)
    if (arrives) await route.fetch().catch(() => null)
    await new Promise(() => {})
  })
  return { held, revive: () => { alive = true } }
}

// WHY: two habits, so one check leaves the day open and no celebration covers it, https://github.com/orbit-habits/orbit-tickets/issues/3160
async function todayWithTwoHabits(page: Page, language: Language, width = 390) {
  await page.setViewportSize({ width, height: width > 1000 ? 800 : 740 })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const id = await createHabit(page, 'Water plants')
  await createHabit(page, 'Read a page')
  const today = todayOf(page, language)
  await page.goto('/')
  await expect(today.log('Water plants').or(today.log('Read a page')).first()).toBeVisible({ timeout: 30_000 })
  if (!await today.log('Water plants').isVisible()) await today.bringToFront('Water plants')
  // WHY: a person looks at the day for a moment before the network drops; the page loads the module of its notes after its first picture, https://github.com/orbit-habits/orbit-tickets/issues/3160
  await page.waitForTimeout(1000)
  return { id, today, words: today.words }
}

async function reopen(context: BrowserContext, width = 390) {
  const again = await context.newPage()
  await again.setViewportSize({ width, height: width > 1000 ? 800 : 740 })
  await again.goto('/')
  return again
}

async function signInAs(context: BrowserContext, email: string, language: Language) {
  await context.clearCookies()
  for (const [path, data] of [['send-code', { email, language }], ['verify-code', { email, code: '424242', language }]] as const) {
    const response = await context.request.post(`/api/auth/${path}`, { data })
    expect(response.ok(), `${path}: ${response.status()}`).toBe(true)
  }
}

const keptStores = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('orbit_kept_checks')).length)

for (const { language, width } of [{ language: 'pt-BR', width: 390 }, { language: 'en', width: 1280 }] as const) {
  test.describe(`${language} at ${width} px`, () => {
    test.use({ language })

    test('a check with no connection says it waits, stays after the page closes, and is saved once when the network returns', async ({ page }) => {
      const { id, today, words } = await todayWithTwoHabits(page, language, width)
      const context = page.context()
      await context.setOffline(true)
      await today.log('Water plants').click()
      await expect(page.getByText(queued(words, 1), { exact: true })).toBeVisible({ timeout: NOTICE_MS })
      await expect(dayCount(page, words, 1, 2)).toBeVisible()
      await page.close()
      await context.setOffline(false)
      expect(await logCount(context, id)).toBe(0)

      const again = await reopen(context, width)
      await expect.poll(() => logCount(context, id), { timeout: 20_000 }).toBe(1)
      await expect(again.getByText(words.common.synced, { exact: true })).toBeVisible()
      await expect(dayCount(again, words, 1, 2)).toBeVisible()
      await again.reload()
      await expect(dayCount(again, words, 1, 2)).toBeVisible({ timeout: 30_000 })
      await again.goto(`/habits/${id}`)
      await expect(again.getByRole('button', { name: words.habits.detail.undoLog, exact: true })).toBeVisible({ timeout: 30_000 })
      expect(await logCount(context, id)).toBe(1)
    })
  })
}

test.describe('pt-BR', () => {
  test.use({ language: 'pt-BR' })

  test('a page opened before the kept check is sent shows it done with the notice, and the server gets it once', async ({ page }) => {
    const { id, today, words } = await todayWithTwoHabits(page, 'pt-BR')
    const context = page.context()
    await context.setOffline(true)
    await today.log('Water plants').click()
    await expect(page.getByText(queued(words, 1), { exact: true })).toBeVisible({ timeout: NOTICE_MS })
    await page.close()
    await context.setOffline(false)

    const again = await context.newPage()
    await again.setViewportSize({ width: 390, height: 740 })
    const server = await serverThatHolds(again, (request) => isLogOf(id)(request) || isLogsOf(id)(request), { arrives: false })
    await again.goto('/')
    await expect(again.getByText(syncing(words, 1), { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(dayCount(again, words, 1, 2)).toBeVisible()
    expect(await logCount(context, id)).toBe(0)
    server.revive()
    const revived = Date.now()
    await expect.poll(() => logCount(context, id), { timeout: SAVED_AFTER_SERVER_RETURNS_MS }).toBe(1)
    expect(Date.now() - revived).toBeLessThanOrEqual(SAVED_AFTER_SERVER_RETURNS_MS)
    await expect(again.getByText(words.common.synced, { exact: true })).toBeVisible()
  })

  test('a check and its undo with no connection on the habit page send nothing, and a skip with no connection is refused at once', async ({ page }) => {
    const { id, today, words } = await todayWithTwoHabits(page, 'pt-BR')
    const context = page.context()
    await context.setOffline(true)
    if (!await today.log('Read a page').isVisible()) await today.bringToFront('Read a page')
    await page.getByRole('button', { name: words.habits.actions.skip, exact: true }).click()
    await expect(page.getByText(words.errors.offlineChange, { exact: true })).toBeVisible({ timeout: NOTICE_MS })
    await expect(dayCount(page, words, 0, 2)).toBeVisible()
    await context.setOffline(false)

    // WHY: the development server reloads the page when its socket comes back with the network, which aborts a navigation of that moment, https://nextjs.org/docs/app/api-reference/cli/next#next-dev-options
    await expect(async () => { await page.goto(`/habits/${id}`) }).toPass({ timeout: 30_000 })
    const log = page.getByRole('button', { name: words.habits.logHabit, exact: true })
    const undo = page.getByRole('button', { name: words.habits.detail.undoLog, exact: true })
    await expect(log).toBeVisible({ timeout: 30_000 })
    await context.setOffline(true)
    await log.click()
    await expect(undo).toBeVisible()
    await expect(page.getByText(queued(words, 1), { exact: true })).toBeVisible({ timeout: NOTICE_MS })
    await undo.click()
    await expect(log).toBeVisible()
    await expect(page.getByText(queued(words, 1), { exact: true })).toHaveCount(0)

    const sent: string[] = []
    page.on('request', (request) => { if (isLogOf(id)(request)) sent.push(request.url()) })
    await context.setOffline(false)
    await page.reload()
    await expect(log).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(2000)
    expect(sent).toEqual([])
    expect(await logCount(context, id)).toBe(0)
  })

  test('a kept check that another device already made stays done', async ({ page }) => {
    const { id, today, words } = await todayWithTwoHabits(page, 'pt-BR')
    const context = page.context()
    await context.setOffline(true)
    await today.log('Water plants').click()
    await expect(page.getByText(queued(words, 1), { exact: true })).toBeVisible({ timeout: NOTICE_MS })
    const otherDevice = await context.request.post(`/api/habits/${id}/log`, { data: {} })
    expect(otherDevice.ok(), await otherDevice.text()).toBe(true)
    expect(await logCount(context, id)).toBe(1)

    await context.setOffline(false)
    await expect(page.getByText(words.common.synced, { exact: true })).toBeVisible({ timeout: 20_000 })
    expect(await logCount(context, id)).toBe(1)
    await page.reload()
    await expect(dayCount(page, words, 1, 2)).toBeVisible({ timeout: 30_000 })
    expect(await logCount(context, id)).toBe(1)
  })

  test('a kept check is never sent by another account in the same browser, and goes out when its account signs in again', async ({ page }, testInfo) => {
    const { id, today, words } = await todayWithTwoHabits(page, 'pt-BR')
    const context = page.context()
    const firstAccount = await context.cookies()
    await context.setOffline(true)
    await today.log('Water plants').click()
    await expect(page.getByText(queued(words, 1), { exact: true })).toBeVisible({ timeout: NOTICE_MS })
    await page.close()
    await context.setOffline(false)

    await signInAs(context, `web${testInfo.parallelIndex}-pro@orbit.test`, 'pt-BR')
    const sent: string[] = []
    context.on('request', (request) => { if (isLogOf(id)(request) || isLogsOf(id)(request)) sent.push(request.url()) })
    const other = await reopen(context)
    await expect(other.getByRole('main')).toBeVisible({ timeout: 30_000 })
    await other.waitForTimeout(4000)
    await expect(other.getByText(syncing(words, 1), { exact: true })).toHaveCount(0)
    await expect(other.getByText(queued(words, 1), { exact: true })).toHaveCount(0)
    expect(sent).toEqual([])
    await other.close()

    await context.clearCookies()
    await context.addCookies(firstAccount)
    expect(await logCount(context, id)).toBe(0)
    const back = await reopen(context)
    await expect.poll(() => logCount(context, id), { timeout: 20_000 }).toBe(1)
    await expect(dayCount(back, words, 1, 2)).toBeVisible()
  })
})

test.describe('en', () => {
  test.use({ language: 'en' })

  test('a check whose answer is lost says it is being sent within 5 seconds, and one key saves one log however many times it is sent', async ({ page }) => {
    const { id, today, words } = await todayWithTwoHabits(page, 'en')
    const context = page.context()
    const server = await serverThatHolds(page, (request) => isLogOf(id)(request) && server.held.length === 0, { arrives: true })
    await today.log('Water plants').click()
    const pressed = Date.now()
    await expect(page.getByText(syncing(words, 1), { exact: true })).toBeVisible({ timeout: NO_ANSWER_NOTICE_MS + 500 })
    expect(Date.now() - pressed).toBeLessThanOrEqual(NO_ANSWER_NOTICE_MS + 500)
    await expect.poll(() => logCount(context, id)).toBe(1)

    const first = server.held[0]!
    const key = first.headers()['idempotency-key']
    expect(key).toBeTruthy()
    const again = await context.request.post(`/api/habits/${id}/log`, { data: first.postDataJSON() ?? {}, headers: { 'Idempotency-Key': key! } })
    expect(again.ok(), await again.text()).toBe(true)
    expect(await logCount(context, id)).toBe(1)

    server.revive()
    await expect(page.getByText(words.common.synced, { exact: true })).toBeVisible({ timeout: SAVED_AFTER_SERVER_RETURNS_MS })
    expect(await logCount(context, id)).toBe(1)
  })

  test('sign out first sends what waits, then asks, and deletes the kept check only after the answer', async ({ page }, testInfo) => {
    const { id, today, words } = await todayWithTwoHabits(page, 'en')
    const context = page.context()
    const server = await serverThatHolds(page, (request) => isLogOf(id)(request) || isLogsOf(id)(request), { arrives: false })
    await today.log('Water plants').click()
    await page.goto('/profile')
    const signOut = page.getByRole('button', { name: words.profile.settingsRows.signOut, exact: true })
    await signOut.click()
    const question = page.getByRole('dialog', { name: words.profile.signOutUnsent.title })
    await expect(question).toBeVisible({ timeout: 10_000 })
    await expect(question.getByText(plural(words.profile.signOutUnsent.message, 1), { exact: true })).toBeVisible()
    await question.getByRole('button', { name: words.profile.signOutUnsent.stay, exact: true }).click()
    await expect(question).toHaveCount(0)
    await expect(page).toHaveURL(/\/profile$/)
    expect(await keptStores(page)).toBe(1)

    await signOut.click()
    await expect(question).toBeVisible({ timeout: 10_000 })
    await question.getByRole('button', { name: words.profile.signOutUnsent.confirm, exact: true }).click()
    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 })
    expect(await keptStores(page)).toBe(0)
    server.revive()
    await signInAs(context, `web${testInfo.parallelIndex}@orbit.test`, 'en')
    expect(await logCount(context, id)).toBe(0)
  })
})
