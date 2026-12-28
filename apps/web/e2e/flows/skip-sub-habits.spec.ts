import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Page } from '@playwright/test'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const words = { en, 'pt-BR': ptBR }

async function create(page: Page, title: string, parentId?: string): Promise<string> {
  const data = parentId ? { title } : { title, frequencyUnit: 'Day', frequencyQuantity: 1 }
  const created = await page.request.post(parentId ? `/api/habits/${parentId}/sub-habits` : '/api/habits', { data })
  expect(created.ok()).toBe(true)
  return ((await created.json()) as { id: string }).id
}

async function seedCleaning(page: Page): Promise<string> {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const cleaning = await create(page, 'Cleaning')
  const kitchen = await create(page, 'Kitchen', cleaning)
  for (const title of ['Dishes', 'Stove']) await create(page, title, kitchen)
  await create(page, 'Bathroom', cleaning)
  return cleaning
}

for (const language of ['en', 'pt-BR'] as const) {
  const copy = words[language].habits.skipQuestion
  const skip = words[language].habits.actions.skip
  test.describe(language, () => {
    test.use({ language })

    test(`asks what to skip in a habit with sub-habits, skips only the chosen ones, and takes them back in one press (${language})`, async ({ page }) => {
      await seedCleaning(page)
      await page.goto('/')
      const wheel = page.locator('[data-scene="dial"]')
      const front = wheel.locator('.k-moon.k-on')
      await expect(front).toContainText('Cleaning')
      await front.getByRole('button', { name: skip, exact: true }).click()
      await expect(page.getByRole('dialog').getByText(copy.title, { exact: true })).toBeVisible()
      await page.getByText(copy.pick, { exact: true }).click()

      const boxes = page.getByRole('dialog').getByRole('checkbox')
      await expect(boxes).toHaveCount(5)
      await page.getByRole('checkbox', { name: 'Kitchen', exact: true }).click()
      for (const title of ['Kitchen', 'Dishes', 'Stove']) await expect(page.getByRole('checkbox', { name: title, exact: true })).toBeChecked()
      for (const title of ['Cleaning', 'Bathroom']) await expect(page.getByRole('checkbox', { name: title, exact: true })).not.toBeChecked()

      const written = page.waitForResponse((response) => response.url().endsWith('/api/habits/bulk/skip') && response.request().method() === 'POST')
      await page.getByRole('dialog').getByRole('button').filter({ hasText: '3' }).click()
      expect((await written).ok()).toBe(true)
      await expect(front).toContainText(language === 'en' ? '0 of 1' : '0 de 1')
      await expect(front).toContainText('Cleaning')

      await page.getByRole('button', { name: words[language].undo.action, exact: true }).click()
      await expect(front).toContainText(language === 'en' ? '0 of 4' : '0 de 4')
      await front.getByRole('button', { name: skip, exact: true }).click()
      await page.getByText(copy.pick, { exact: true }).click()
      await expect(boxes).toHaveCount(5)
    })
  })
}

test('skips only the habit and keeps its sub-habits, or skips the whole group', async ({ page, today }) => {
  await seedCleaning(page)
  await create(page, 'Walk')
  await page.goto('/')
  const front = page.locator('.k-moon.k-on')
  const cleaning = page.locator('.k-moon').filter({ hasText: 'Cleaning' })
  const askAbout = () => front.getByRole('button', { name: today.words.habits.actions.skip, exact: true }).click()
  await expect(front).toContainText('Cleaning')
  await askAbout()
  const group = page.waitForResponse((response) => response.url().endsWith('/api/habits/bulk/skip') && response.request().method() === 'POST')
  await page.getByText('Skip all', { exact: true }).click()
  expect((await group).ok()).toBe(true)
  await expect(cleaning).toHaveCount(0)
  await expect(front).toContainText('Walk')
  await page.getByRole('button', { name: today.words.undo.action, exact: true }).click()
  await expect(cleaning).not.toHaveCount(0)

  await today.bringToFront('Cleaning')
  await askAbout()
  const one = page.waitForResponse((response) => /\/api\/habits\/[^/]+\/skip$/.test(response.url()) && response.request().method() === 'POST')
  await page.getByText('Only Cleaning', { exact: true }).click()
  expect((await one).ok()).toBe(true)
  await page.reload()
  await expect(cleaning.first()).toContainText('0 of 4')
})

test('asks the same from the search and from the page of a habit', async ({ page, today }) => {
  const cleaning = await seedCleaning(page)
  const { command, habits } = today.words
  const question = page.getByRole('dialog').getByText(habits.skipQuestion.title, { exact: true })
  const group = () => page.waitForResponse((response) => response.url().endsWith('/api/habits/bulk/skip') && response.request().method() === 'POST')
  await page.goto('/')
  await expect(page.locator('.k-moon.k-on')).toContainText('Cleaning')
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByText(command.skipHabit, { exact: true }).click()
  await page.getByRole('option', { name: 'Cleaning', exact: true }).click()
  await expect(question).toBeVisible()
  await page.getByText(habits.skipQuestion.pick, { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Bathroom', exact: true }).click()
  const single = page.waitForResponse((response) => /\/skip$/.test(response.url()) && response.request().method() === 'POST')
  await page.getByRole('dialog').getByRole('button').filter({ hasText: '1' }).click()
  expect((await single).ok()).toBe(true)

  await page.goto(`/habits/${cleaning}`)
  await page.getByRole('button', { name: habits.actions.more, exact: true }).click()
  await page.getByRole('menuitem', { name: habits.actions.skip, exact: true }).click()
  await expect(question).toBeVisible()
  const written = group()
  await page.getByText(habits.skipQuestion.all, { exact: true }).click()
  expect((await written).ok()).toBe(true)
  await page.goto('/')
  await expect(page.locator('.k-moon').filter({ hasText: 'Cleaning' })).toHaveCount(0)
})
