import type { Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test.use({ person: 'pro' })
test.setTimeout(180_000)

const DAY_MS = 86_400_000
const DAILY = { frequencyUnit: 'Day', frequencyQuantity: 1 }
const FLEXIBLE = { frequencyUnit: 'Week', frequencyQuantity: 3, isFlexible: true }
const dayIn = (timeZone: string, daysAgo: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(Date.now() - daysAgo * DAY_MS))

async function setTimeZone(page: Page, timeZone: string) {
  expect((await page.request.put('/api/profile/timezone', { data: { timeZone } })).ok()).toBe(true)
}

async function createHabit(page: Page, title: string, schedule: object) {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', { data: { title, ...schedule } })
  expect(created.ok(), await created.text()).toBe(true)
  return ((await created.json()) as { id: string }).id
}

async function logOnToday(page: Page, id: string, title: string, { returning = false } = {}) {
  await page.goto('/')
  if (returning) {
    await expect(page.getByRole('heading', { level: 2, name: en.today.return.title.replace('|', ' ') })).toBeVisible()
    await page.getByRole('button', { name: en.today.return.seeDay, exact: true }).click()
  }
  // WHY: the web sends a check to its API route with a time limit, so one check with no answer holds no other, https://github.com/orbit-habits/orbit-tickets/issues/3167
  const logged = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && new URL(request.url()).pathname === `/api/habits/${id}/log`
  })
  await page.getByRole('button', { name: `Log habit: ${title}`, exact: true }).click()
  expect((await logged).ok()).toBe(true)
}

const COMEBACK = 'Resume after 7+ days of inactivity'

const medal = (page: Page, name: string) => page.locator('[data-scene="medal"]').filter({ has: page.getByText(name, { exact: true }) })
const rule = (page: Page, text: string) => page.getByText(text, { exact: true })

async function expectLocked(page: Page, name: string, text: string) {
  await expect(rule(page, text)).toBeVisible()
  await expect(medal(page, name)).toHaveCount(0)
}

async function expectEarned(page: Page, name: string, text: string) {
  await expect(medal(page, name)).toBeVisible()
  await expect(medal(page, name).getByText(text, { exact: true })).toBeVisible()
  await expect(rule(page, text)).toHaveCount(1)
}

test('the first log of a new account earns Liftoff and leaves Comeback locked', async ({ page, today }) => {
  const id = await createHabit(page, 'Stretch', DAILY)
  await logOnToday(page, id, 'Stretch')
  await expect(today.doneMoment()).toBeVisible()

  await page.goto('/progress/achievements')
  await expectEarned(page, 'Liftoff', 'Complete your first habit')
  await expectLocked(page, 'Comeback', COMEBACK)
})

test.describe('a person who comes back', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' })

  // WHY: the reset of an account keeps its time zone, and the next flow of this worker uses the same account. https://github.com/orbit-habits/orbit-api/blob/main/src/Orbit.Domain/Entities/User.cs
  test.afterEach(({ page }) => setTimeZone(page, new Intl.DateTimeFormat().resolvedOptions().timeZone))

  // WHY: the API takes a log at most 7 days back, and Comeback needs an older one. Kiritimati is 25 hours ahead of Pago Pago, so a log 7 days back there is at least 8 days back here. https://www.iana.org/time-zones
  test('the first log after 7 quiet days earns Comeback', async ({ page }) => {
    await setTimeZone(page, 'Pacific/Pago_Pago')
    const earlier = dayIn('Pacific/Pago_Pago', 7)
    const task = await createHabit(page, 'Buy a mat', { dueDate: earlier })
    const logged = await page.request.post(`/api/habits/${task}/log`, { data: { date: earlier } })
    expect(logged.ok(), await logged.text()).toBe(true)
    await page.goto('/progress/achievements')
    await expectLocked(page, 'Comeback', COMEBACK)

    await setTimeZone(page, 'Pacific/Kiritimati')
    const id = await createHabit(page, 'Stretch', DAILY)
    await logOnToday(page, id, 'Stretch', { returning: true })
    await page.goto('/progress/achievements')
    await expectEarned(page, 'Comeback', COMEBACK)
  })

  test('a skipped flexible habit more than 7 days back leaves Comeback locked on the first real log', async ({ page }) => {
    await setTimeZone(page, 'Pacific/Pago_Pago')
    const earlier = dayIn('Pacific/Pago_Pago', 7)
    const id = await createHabit(page, 'Read', { ...FLEXIBLE, dueDate: earlier })
    const skipped = await page.request.post(`/api/habits/${id}/skip`, { data: { date: earlier } })
    expect(skipped.ok(), await skipped.text()).toBe(true)

    await setTimeZone(page, 'Pacific/Kiritimati')
    await logOnToday(page, id, 'Read')
    await page.goto('/progress/achievements')
    await expectLocked(page, 'Comeback', COMEBACK)
  })

  test('a skipped flexible habit in the 7 quiet days still earns Comeback on the next real log', async ({ page }) => {
    await setTimeZone(page, 'Pacific/Pago_Pago')
    const earlier = dayIn('Pacific/Pago_Pago', 7)
    const task = await createHabit(page, 'Buy a mat', { dueDate: earlier })
    const logged = await page.request.post(`/api/habits/${task}/log`, { data: { date: earlier } })
    expect(logged.ok(), await logged.text()).toBe(true)

    await setTimeZone(page, 'Pacific/Kiritimati')
    const yesterday = dayIn('Pacific/Kiritimati', 1)
    const id = await createHabit(page, 'Read', { ...FLEXIBLE, dueDate: yesterday })
    const skipped = await page.request.post(`/api/habits/${id}/skip`, { data: { date: yesterday } })
    expect(skipped.ok(), await skipped.text()).toBe(true)

    await logOnToday(page, id, 'Read', { returning: true })
    await page.goto('/progress/achievements')
    await expectEarned(page, 'Comeback', COMEBACK)
  })
})
