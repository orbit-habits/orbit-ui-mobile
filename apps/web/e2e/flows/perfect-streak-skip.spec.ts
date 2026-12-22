import type { Page } from '@playwright/test'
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

async function logHabitButton(page: Page, id: string, title: string) {
  // WHY: the web write is a Server Action, which posts to the page itself https://nextjs.org/docs/app/getting-started/mutating-data
  const logged = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && 'next-action' in request.headers() && (request.postData() ?? '').includes(id)
  })
  await page.getByRole('button', { name: new RegExp(`^(Not done|Overdue), Log Habit: ${title}$`) }).click()
  expect((await logged).ok()).toBe(true)
}

const tile = (page: Page, id: string) => page.locator(`[data-achievement-id="${id}"]`)

test('skipping a flexible habit today leaves Perfect day locked until every due habit is completed', async ({ page }) => {
  const readId = await createHabit(page, 'Read', FLEXIBLE_THREE_PER_WEEK)
  const stretchId = await createHabit(page, 'Stretch', FLEXIBLE_THREE_PER_WEEK)

  await page.goto('/')
  const readRow = page.getByTestId('habit-row').and(page.locator('[data-habit-title="Read"]'))
  await expect(readRow).toBeVisible()
  await readRow.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Skip' }).click()
  await expect(readRow).toHaveCount(0)

  await logHabitButton(page, stretchId, 'Stretch')

  await page.goto('/progress/achievements')
  await expect(tile(page, 'perfect_day')).toContainText('Complete all habits in a day')
  await expect(tile(page, 'perfect_day')).not.toContainText('Earned')

  await page.goto('/')
  await page.getByRole('radio', { name: 'All', exact: true }).click()
  await expect(readRow).toBeVisible()
  await logHabitButton(page, readId, 'Read')

  await page.goto('/progress/achievements')
  await expect(tile(page, 'perfect_day')).toContainText('Earned')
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
  await expect(tile(page, 'perfect_day')).toContainText('Earned')
  await expect(tile(page, 'perfect_week')).toContainText('Complete all habits for 7 consecutive days')
  await expect(tile(page, 'perfect_week')).not.toContainText('Earned')
})
