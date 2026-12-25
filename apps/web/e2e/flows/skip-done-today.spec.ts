import { expect, test } from './support'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 360, height: 640 } })

async function allListDateHeadingsAndTitles(page: Page) {
  return page.locator('fieldset').locator('h2, [data-testid="habit-row"]').evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-habit-title') ?? element.textContent))
}

test('a habit done today waits for its next date on All, has no Skip in its menu, and a habit due today still has it', async ({ page, today }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  for (const title of ['Stretch', 'Walk']) {
    const created = await page.request.post('/api/habits', {
      data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 },
    })
    expect(created.ok()).toBe(true)
  }
  await page.goto('/')
  const notDone = page.getByRole('button', { name: 'Log habit: Stretch', exact: true })
  // WHY: a tap before the page hydrates does nothing, so the tap repeats until the habit leaves Today as done. https://playwright.dev/docs/test-assertions#expecttopass
  await expect(async () => {
    if (await notDone.isVisible()) await notDone.click()
    await expect(notDone).toHaveCount(0, { timeout: 3000 })
  }).toPass({ timeout: 30_000 })

  await page.getByRole('button', { name: today.words.celebration.close, exact: true }).click()
  await page.getByRole('radio', { name: 'All', exact: true }).click()

  const stretch = page.getByTestId('habit-row').and(page.locator('[data-habit-title="Stretch"]'))
  await expect.poll(() => allListDateHeadingsAndTitles(page)).toEqual(['Today', 'Walk', 'Tomorrow', 'Stretch'])
  await expect(stretch).not.toHaveAttribute('data-done', 'true')
  await expect(stretch.getByRole('button', { name: 'Stretch, Habit due tomorrow', exact: true })).toBeVisible()

  await stretch.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Skip' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByTestId('habit-row').and(page.locator('[data-habit-title="Walk"]')).click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Skip' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: today.words.habits.listOptions, exact: true }).click()
  const showCompleted = page.getByRole('menuitemcheckbox', { name: today.words.habits.showCompletedMenu, exact: true })
  await expect(showCompleted).not.toBeChecked()
  await showCompleted.click()
  await expect.poll(() => allListDateHeadingsAndTitles(page)).toEqual(['Today', 'Stretch', 'Walk'])
  await expect(stretch).toHaveAttribute('data-done', 'true')
})

test('See today shows the done habit on Today, and All still keeps it under its next date', async ({ page, today }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.post('/api/habits', { data: { title: 'Stretch', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  await page.goto('/')
  const notDone = page.getByRole('button', { name: 'Log habit: Stretch', exact: true })
  // WHY: a tap before the page hydrates does nothing, so the tap repeats until the habit leaves Today as done. https://playwright.dev/docs/test-assertions#expecttopass
  await expect(async () => {
    if (await notDone.isVisible()) await notDone.click()
    await expect(notDone).toHaveCount(0, { timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await today.seeDay()
  await expect(today.unlog('Stretch')).toBeVisible()

  await page.getByRole('radio', { name: 'All', exact: true }).click()
  await expect.poll(() => allListDateHeadingsAndTitles(page)).toEqual(['Tomorrow', 'Stretch'])
  await page.getByRole('button', { name: today.words.habits.listOptions, exact: true }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: today.words.habits.showCompletedMenu, exact: true })).not.toBeChecked()
})
