import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Page } from '@playwright/test'
import { expect, finishCreate, test } from './support'

// WHY: a person writes a habit in their own words and Orbit reads the right day: a bill on day 30, a dentist on the next Friday. https://github.com/orbit-habits/orbit-tickets/issues/3195
test.use({ viewport: { width: 360, height: 640 } })

const CASES = {
  'pt-BR': {
    words: ptBR,
    bill: { phrase: 'todo dia 30 pagar conta', title: 'pagar conta' },
    yearly: { phrase: 'todo dia 30 de janeiro pagar IPVA', title: 'pagar IPVA', when: 'todo ano em 30 de janeiro' },
    dentist: { phrase: 'dentista sexta às 15h', title: 'dentista', time: '15:00' },
    medicine: { phrase: 'tomar remédio às 8h e às 20h', title: 'tomar remédio', line: 'Um hábito tem uma hora. Crie outro para as 20:00.' },
    unread: ['segunda via do boleto', 'última sexta do mês pagar conta'],
  },
  en: {
    words: en,
    bill: { phrase: 'every 30th pay the bill', title: 'pay the bill' },
    yearly: { phrase: 'every January 30 renew the car tax', title: 'renew the car tax', when: 'every year on January 30' },
    dentist: { phrase: 'dentist on Friday at 3', title: 'dentist', time: '03:00' },
    medicine: { phrase: 'walk the dog at 7am and 7pm', title: 'walk the dog', line: 'A habit has one time. Create another one for 19:00.' },
    unread: ['second monday of the month pay bill'],
  },
} as const

interface SavedItem {
  title: string
  frequencyUnit?: string | null
  frequencyQuantity?: number | null
  monthDays?: number[] | null
  days?: string[] | null
  dueDate?: string | null
  dueTime?: string | null
}

async function openCreate(page: Page, words: typeof en) {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/')
  await expect(page.getByRole('radio', { name: words.habits.viewAll, exact: true })).toBeVisible()
  await page.getByRole('button', { name: words.nav.createHabit, exact: true })
    .or(page.getByRole('button', { name: words.habits.createManually, exact: true })).first().click()
}

async function write(page: Page, words: typeof en, phrase: string) {
  await page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill(phrase)
  await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
}

async function saved(page: Page, title: string): Promise<SavedItem | undefined> {
  // WHY: the list holds 50 items a page, and the account keeps the items of earlier runs, so the flow asks for the title. https://github.com/orbit-habits/orbit-tickets/issues/3195
  const response = await page.request.get(`/api/habits?search=${encodeURIComponent(title)}&pageSize=200`)
  expect(response.ok()).toBe(true)
  const { items = [] } = (await response.json()) as { items?: SavedItem[] }
  return [...items].reverse().find((item) => item.title.toLowerCase() === title)
}

async function save(page: Page, words: typeof en, submit: string) {
  await finishCreate(page, words, submit)
  await page.getByRole('button', { name: submit, exact: true }).click()
  await expect(page.getByRole('button', { name: words.result.seeToday, exact: true })
    .or(page.getByRole('button', { name: words.result.seeCalendar, exact: true }))).toBeVisible()
}

for (const language of ['pt-BR', 'en'] as const) {
  const { words, bill, yearly, dentist, medicine, unread } = CASES[language]
  test.describe(language, () => {
    test.use({ language })

    test(`a day of the month before the name saves a monthly habit on that day (${language})`, async ({ page }) => {
      await openCreate(page, words)
      await write(page, words, bill.phrase)
      await expect(page.getByRole('heading', { name: words.habits.flow.when.question, exact: true })).toHaveCount(0)
      await save(page, words, words.habits.createHabit)
      const item = await saved(page, bill.title)
      expect(item, `${bill.title} is saved`).toBeDefined()
      expect(item).toMatchObject({ frequencyUnit: 'Month', monthDays: [30] })
    })

    test(`a day and a month after a repeat word save a habit every year on that date (${language})`, async ({ page }) => {
      await openCreate(page, words)
      await write(page, words, yearly.phrase)
      await expect(page.getByRole('heading', { name: words.habits.flow.when.question, exact: true })).toHaveCount(0)
      await finishCreate(page, words, words.habits.createHabit)
      const sentence = page.getByRole('main')
      await expect(sentence).toContainText(`${yearly.title} ${yearly.when}`)
      await save(page, words, words.habits.createHabit)
      const item = await saved(page, yearly.title.toLowerCase())
      expect(item, `${yearly.title} is saved`).toBeDefined()
      expect(item?.title).toBe(yearly.title)
      expect(item).toMatchObject({ frequencyUnit: 'Year', frequencyQuantity: 1 })
      const today = new Date().toLocaleDateString('sv')
      const year = Number(today.slice(0, 4))
      const next = `${year}-01-30` >= today ? `${year}-01-30` : `${year + 1}-01-30`
      expect(item?.dueDate?.slice(0, 10)).toBe(next)
    })

    test(`one weekday with no repeat word saves a task on the next one (${language})`, async ({ page }) => {
      await openCreate(page, words)
      await write(page, words, dentist.phrase)
      await expect(page.getByRole('heading', { name: words.habits.flow.when.question, exact: true })).toHaveCount(0)
      if (language === 'en') {
        await expect(page.getByRole('heading', { name: words.habits.flow.time.question, exact: true })).toBeVisible()
      }
      await save(page, words, words.habits.createTask)
      const item = await saved(page, dentist.title)
      expect(item, `${dentist.title} is saved`).toBeDefined()
      expect(item?.frequencyUnit ?? null).toBeNull()
      expect(item?.dueTime).toMatch(new RegExp(`^${dentist.time}`))
      const today = new Date().toLocaleDateString('sv')
      const date = new Date(`${item!.dueDate!.slice(0, 10)}T12:00:00`)
      expect(date.getDay(), 'the saved day is a Friday').toBe(5)
      expect(item!.dueDate!.slice(0, 10) >= today).toBe(true)
      expect((date.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000).toBeLessThanOrEqual(7)
    })

    test(`a second hour leaves the name and the time step says that a habit has one time (${language})`, async ({ page }) => {
      await openCreate(page, words)
      await write(page, words, medicine.phrase)
      await page.getByRole('radio', { name: new RegExp(`^${words.habits.flow.when.everyDay}`) }).click()
      await expect(page.getByRole('heading', { name: words.habits.flow.time.question, exact: true })).toBeVisible()
      await expect(page.getByText(medicine.line, { exact: true })).toBeVisible()
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await save(page, words, words.habits.createHabit)
      const item = await saved(page, medicine.title)
      expect(item, `${medicine.title} is saved`).toBeDefined()
      expect(item?.dueTime).toMatch(/^0[78]:00/)
    })

    test(`words that only look like a day keep the whole name and open When (${language})`, async ({ page }) => {
      for (const phrase of unread) {
        await openCreate(page, words)
        await write(page, words, phrase)
        await expect(page.getByRole('heading', { name: words.habits.flow.when.question, exact: true })).toBeVisible()
        await expect(page.getByRole('main')).toContainText(phrase)
      }
    })
  })
}
