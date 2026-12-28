import type { Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test.use({ person: 'pro' })
test.setTimeout(180_000)

const DAY_MS = 86_400_000
const FLEXIBLE_THREE_PER_WEEK = { frequencyUnit: 'Week', frequencyQuantity: 3, isFlexible: true }
const FLEXIBLE_SEVEN_PER_WEEK = { frequencyUnit: 'Week', frequencyQuantity: 7, isFlexible: true }

const dayIn = (timeZone: string, daysAgo: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(Date.now() - daysAgo * DAY_MS))

async function createHabit(page: Page, title: string, schedule: object) {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', { data: { title, ...schedule } })
  expect(created.ok(), await created.text()).toBe(true)
  return ((await created.json()) as { id: string }).id
}

function serverAction(page: Page, id: string) {
  // WHY: the web sends a change to its API route with a time limit, so one change with no answer holds no other, https://github.com/orbit-habits/orbit-tickets/issues/3167
  return page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && new URL(request.url()).pathname.startsWith(`/api/habits/${id}/`)
  })
}

async function logHabitButton(page: Page, id: string, title: string) {
  const logged = serverAction(page, id)
  await page.getByRole('button', { name: new RegExp(`^(?:[^:]+, )?Log habit: ${title}$`) }).click()
  expect((await logged).ok()).toBe(true)
}

type Achievement = 'perfect_day' | 'perfect_week'
const earnedMedal = (page: Page, id: Achievement) => page.locator('[data-scene="medal"]').filter({ hasText: en.gamification.achievements[id].name })
const lockedRow = (page: Page, id: Achievement) => page.locator('[data-slot="list-row-body"]').filter({ hasText: en.gamification.achievements[id].description })

test('skipping a flexible habit today leaves Perfect day locked until every due habit is completed', async ({ page }) => {
  const readId = await createHabit(page, 'Read', FLEXIBLE_THREE_PER_WEEK)
  const stretchId = await createHabit(page, 'Stretch', FLEXIBLE_THREE_PER_WEEK)

  await page.goto('/')
  await page.getByRole('radio', { name: 'All', exact: true }).click()
  const readRow = page.getByTestId('habit-row').and(page.locator('[data-habit-title="Read"]'))
  await expect(readRow).toBeVisible()
  await readRow.click({ button: 'right' })
  const skipped = serverAction(page, readId)
  await page.getByRole('menuitem', { name: 'Skip' }).click()
  expect((await skipped).ok()).toBe(true)

  await logHabitButton(page, stretchId, 'Stretch')

  await page.goto('/progress/achievements')
  await expect(lockedRow(page, 'perfect_day')).toBeVisible()
  await expect(earnedMedal(page, 'perfect_day')).toHaveCount(0)

  await page.goto('/')
  await page.getByRole('radio', { name: 'All', exact: true }).click()
  await expect(readRow).toBeVisible()
  await logHabitButton(page, readId, 'Read')

  await page.goto('/progress/achievements')
  await expect(earnedMedal(page, 'perfect_day')).toBeVisible()
  await expect(lockedRow(page, 'perfect_day')).toHaveCount(0)
})

test('skipping a flexible habit on past days leaves Perfect week locked when logging today', async ({ page }) => {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const id = await createHabit(page, 'Read', { ...FLEXIBLE_SEVEN_PER_WEEK, dueDate: dayIn(timeZone, 6) })
  for (let daysAgo = 6; daysAgo >= 1; daysAgo -= 1) {
    const skipped = await page.request.post(`/api/habits/${id}/skip`, { data: { date: dayIn(timeZone, daysAgo) } })
    expect(skipped.ok(), await skipped.text()).toBe(true)
  }

  await page.goto('/')
  await logHabitButton(page, id, 'Read')

  await page.goto('/progress/achievements')
  await expect(earnedMedal(page, 'perfect_day')).toBeVisible()
  await expect(lockedRow(page, 'perfect_day')).toHaveCount(0)
  await expect(lockedRow(page, 'perfect_week')).toBeVisible()
  await expect(earnedMedal(page, 'perfect_week')).toHaveCount(0)
})
