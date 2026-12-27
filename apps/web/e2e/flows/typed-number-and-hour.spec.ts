import type { Page } from '@playwright/test'
import { expect, finishCreate, test, WORDS } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function habitHour(page: Page, title: string) {
  const response = await page.request.get('/api/habits')
  expect(response.ok()).toBe(true)
  const body = await response.json() as { items?: { title: string; dueTime?: string | null }[] } | { title: string; dueTime?: string | null }[]
  const habits = Array.isArray(body) ? body : body.items ?? []
  return habits.find((habit) => habit.title.toLowerCase() === title.toLowerCase())?.dueTime?.slice(0, 5) ?? null
}

async function goalNamed(page: Page, title: string) {
  const response = await page.request.get('/api/goals')
  expect(response.ok()).toBe(true)
  const body = await response.json() as { items?: { id: string; title: string; targetValue: number; currentValue: number }[] } | { id: string; title: string; targetValue: number; currentValue: number }[]
  const goals = Array.isArray(body) ? body : body.items ?? []
  return goals.find((goal) => goal.title === title) ?? null
}

test.describe('pt-BR', () => {
  test.use({ language: 'pt-BR' })
  const words = WORDS['pt-BR']

  test('a tap on "Outro horário" selects the old hour, 730 replaces it, and an hour that Orbit cannot read stays with how to write it', async ({ page }) => {
    test.setTimeout(240_000)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    await page.goto('/habits/new')
    await page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill('Ler')
    const next = page.getByRole('button', { name: words.habits.flow.continue, exact: true })
    await next.click()
    await page.getByRole('radio', { name: new RegExp(`^${escaped(words.habits.flow.when.everyDay)}`) }).click()
    const question = page.getByRole('heading', { name: words.habits.flow.time.question, exact: true })
    await expect(question).toBeVisible()
    await page.getByRole('radio', { name: words.habits.flow.time.freeLabel, exact: true }).click()
    const field = page.getByRole('textbox', { name: words.habits.flow.time.freeLabel, exact: true })
    await expect(field).toHaveValue('18:00')

    await field.click()
    await page.keyboard.type('25:00')
    await field.blur()
    const hint = words.common.timeExample.replace('{example}', '19:30')
    await expect(field).toHaveValue('25:00')
    await expect(page.getByText(hint, { exact: true })).toBeVisible()
    await next.click()
    await expect(question).toBeVisible()
    await expect(field).toHaveValue('25:00')

    await field.click()
    await page.keyboard.type('19h30')
    await expect(page.getByText(hint, { exact: true })).toHaveCount(0)
    await field.blur()
    await expect(field).toHaveValue('19:30')

    await field.click()
    await page.keyboard.press('Backspace')
    await expect(field).toBeVisible()
    await expect(field).toHaveValue('')
    await page.keyboard.type('730')
    await expect(field).toHaveValue('730')
    await page.screenshot({ path: test.info().outputPath('hour-typed.png') })
    await next.click()

    await expect(page.getByRole('heading', { name: words.habits.flow.reminder.question.replace('{time}', '07:30'), exact: true })).toBeVisible()
    await finishCreate(page, words, words.habits.createHabit)
    await page.getByRole('button', { name: words.habits.createHabit, exact: true }).click()
    await expect.poll(() => habitHour(page, 'Ler'), { timeout: 30_000 }).toBe('07:30')
  })

  test('a goal of "10.000" passos saves ten thousand, and "1.500" of progress saves one thousand five hundred', async ({ page }) => {
    test.setTimeout(240_000)
    await page.goto('/progress/goals')
    await page.getByRole('button', { name: words.goals.create, exact: true }).first().dispatchEvent('click')
    await page.getByRole('textbox', { name: words.goals.form.title, exact: true }).fill('Caminhar')
    await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
    await page.getByRole('textbox', { name: words.goals.form.targetValueQuestion, exact: true }).fill('10.000')
    await page.getByRole('textbox', { name: words.goals.form.unitQuestion, exact: true }).fill('passos')
    const dialog = page.getByRole('dialog', { name: words.goals.create, exact: true })
    await expect(dialog.getByRole('button', { name: new RegExp(`: 10\\.000 passos$`) })).toBeVisible()
    await createGoal(page, words)
    await expect.poll(async () => (await goalNamed(page, 'Caminhar'))?.targetValue, { timeout: 30_000 }).toBe(10_000)

    const created = await page.request.post('/api/goals', { data: { title: 'Guardar dinheiro', targetValue: 20_000, unit: 'reais', type: 'Standard' } })
    expect(created.ok()).toBe(true)
    const goal = (await goalNamed(page, 'Guardar dinheiro'))!
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    await page.goto(`/progress/goals/${goal.id}`)
    await page.getByRole('button', { name: words.goals.updateProgress, exact: true }).dispatchEvent('click')
    const progress = page.getByRole('textbox', { name: words.goals.form.progressQuestion, exact: true })
    await progress.fill('1.500')
    await page.getByRole('button', { name: words.common.save, exact: true }).click()
    await expect.poll(async () => (await goalNamed(page, 'Guardar dinheiro'))?.currentValue, { timeout: 30_000 }).toBe(1500)
  })
})

test.describe('en', () => {
  test.use({ language: 'en' })
  const words = WORDS.en

  test('a goal of "10,000" steps saves ten thousand', async ({ page }) => {
    test.setTimeout(240_000)
    await page.goto('/progress/goals')
    await page.getByRole('button', { name: words.goals.create, exact: true }).first().dispatchEvent('click')
    await page.getByRole('textbox', { name: words.goals.form.title, exact: true }).fill('Walk')
    await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
    await page.getByRole('textbox', { name: words.goals.form.targetValueQuestion, exact: true }).fill('10,000')
    await page.getByRole('textbox', { name: words.goals.form.unitQuestion, exact: true }).fill('steps')
    await expect(page.getByRole('dialog', { name: words.goals.create, exact: true }).getByRole('button', { name: /: 10,000 steps$/ })).toBeVisible()
    await createGoal(page, words)
    await expect.poll(async () => (await goalNamed(page, 'Walk'))?.targetValue, { timeout: 30_000 }).toBe(10_000)
  })
})

async function createGoal(page: Page, words: typeof WORDS.en) {
  const dialog = page.getByRole('dialog', { name: words.goals.create, exact: true })
  const save = dialog.getByRole('button', { name: words.goals.create, exact: true })
  const next = dialog.getByRole('button', { name: words.habits.flow.continue, exact: true })
  for (let turn = 0; turn < 8 && !(await save.isVisible()); turn += 1) {
    if (await next.isVisible()) await next.click()
    else await dialog.getByRole('radio').first().click()
    await page.waitForTimeout(400)
  }
  await save.click()
  await expect(dialog).toHaveCount(0, { timeout: 30_000 })
}
