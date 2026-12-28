import type { Page } from '@playwright/test'
import { expect, test, WORDS } from './support'

const words = WORDS.en
const deadline = words.goals.flow.deadline

// WHY: in December the end of the month and the end of the year are the same day, so the flow holds the clock of the page on a day of December. https://playwright.dev/docs/clock
const DECEMBER_DAY = new Date('2026-12-14T15:00:00Z')

async function reachDeadline(page: Page) {
  await page.goto('/progress/goals')
  await page.getByRole('button', { name: words.progressScreen.goals.createAction, exact: true }).click()
  await page.locator('input[name="goal-title"]').fill('Read 12 books')
  await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
  const amount = page.getByRole('textbox', { name: words.goals.form.targetValueQuestion })
  await amount.fill('12')
  await page.locator('input[name="goal-unit"]').fill('books')
  await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
  return page.getByRole('radiogroup', { name: words.goals.form.deadlineQuestion })
}

async function openDeadlineAgain(page: Page, shown: RegExp) {
  await page.getByRole('button', { name: shown }).click()
  return page.getByRole('radiogroup', { name: words.goals.form.deadlineQuestion })
}

const deadlineWord = new RegExp(`^${words.goalSentence.change.replace('{part}', words.goals.flow.summary.deadline).replace('{value}', '.*')}$`)

test.use({ viewport: { width: 360, height: 640 } })

test('in December, the By when step keeps End of year checked after the person chose it, and End of month after End of month', async ({ page }) => {
  test.setTimeout(120_000)
  await page.clock.setFixedTime(DECEMBER_DAY)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)

  let answers = await reachDeadline(page)
  await expect(answers).toBeVisible()
  await answers.getByRole('radio', { name: deadline.yearEnd, exact: true }).click()
  await expect(answers).toHaveCount(0)

  answers = await openDeadlineAgain(page, deadlineWord)
  await expect(answers.getByRole('radio', { name: deadline.yearEnd, exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(answers.getByRole('radio', { name: deadline.monthEnd, exact: true })).toHaveAttribute('aria-checked', 'false')
  await page.screenshot({ path: 'test-results/goal-deadline-year-end.png' })

  await answers.getByRole('radio', { name: deadline.monthEnd, exact: true }).click()
  answers = await openDeadlineAgain(page, deadlineWord)
  await expect(answers.getByRole('radio', { name: deadline.monthEnd, exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(answers.getByRole('radio', { name: deadline.yearEnd, exact: true })).toHaveAttribute('aria-checked', 'false')
})
