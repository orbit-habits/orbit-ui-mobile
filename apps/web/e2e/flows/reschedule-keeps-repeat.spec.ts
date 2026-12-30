import { formatAPIDate, formatLocaleDate, parseAPIDate } from '@orbit/shared/utils'
import { expect, test } from './support'

const COPY = {
  en: { title: 'Reschedule to when?', tomorrow: 'Tomorrow', pickDay: 'Pick a day', moved: (date: string) => `1 habit moved to ${date}.`, undo: 'Undo', viewport: { width: 1280, height: 800 } },
  'pt-BR': { title: 'Reagendar para quando?', tomorrow: 'Amanhã', pickDay: 'Escolher um dia', moved: (date: string) => `1 hábito foi para ${date}.`, undo: 'Desfazer', viewport: { width: 390, height: 844 } },
} as const

function addDays(dateStr: string, days: number): string {
  const date = parseAPIDate(dateStr)
  date.setDate(date.getDate() + days)
  return formatAPIDate(date)
}

for (const language of ['en', 'pt-BR'] as const) {
  const copy = COPY[language]

  test.describe(language, () => {
    test.use({ language, viewport: copy.viewport })

    test(`Reschedule, Tomorrow moves one turn of a daily habit, keeps its repeat and undoes in one press (${language})`, async ({ page, today }) => {
      test.setTimeout(180_000)
      const { words } = today
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const todayStr = formatAPIDate(new Date())
      const tomorrowStr = addDays(todayStr, 1)
      const dayAfterStr = addDays(todayStr, 2)
      const created = await page.request.post('/api/habits', { data: { title: 'Take the vitamin', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: todayStr, dueTime: '08:00' } })
      expect(created.ok()).toBe(true)
      const { id } = (await created.json()) as { id: string }
      expect((await page.request.post('/api/habits', { data: { title: 'Water the plants', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: todayStr, dueTime: '09:00' } })).ok()).toBe(true)

      const dial = page.getByRole('list', { name: words.habits.sectionLabel, exact: true })
      const vitamin = dial.getByRole('button', { name: /^Take the vitamin(,|$)/ })
      await page.goto('/')
      await expect(vitamin).toBeVisible()
      await today.bringToFront('Take the vitamin')

      const reschedule = page.getByRole('button', { name: words.habits.actions.reschedule, exact: true })
      const sheet = page.getByRole('dialog', { name: copy.title })

      await reschedule.click()
      await expect(sheet).toBeVisible()
      await expect(sheet.getByRole('button', { name: copy.tomorrow, exact: true })).toBeVisible()
      await sheet.getByRole('button', { name: copy.pickDay, exact: true }).click()
      const calendar = page.getByRole('dialog', { name: words.common.selectDate })
      await expect(calendar).toBeVisible()
      if (todayStr.slice(0, 7) === tomorrowStr.slice(0, 7)) await expect(calendar.locator(`button[data-day="${todayStr}"]`)).toBeDisabled()
      await expect(calendar.locator(`button[data-day="${tomorrowStr}"]`)).toBeEnabled()
      await page.keyboard.press('Escape')
      await expect(calendar).toHaveCount(0)
      if (await sheet.isVisible()) await page.keyboard.press('Escape')
      await expect(sheet).toHaveCount(0)
      await expect(vitamin).toBeVisible()
      expect(((await (await page.request.get(`/api/habits/${id}`)).json()) as { frequencyUnit: string | null }).frequencyUnit).toBe('Day')

      await today.bringToFront('Take the vitamin')
      await reschedule.click()
      await expect(sheet).toBeVisible()
      await sheet.getByRole('button', { name: copy.tomorrow, exact: true }).click()

      await expect(sheet).toHaveCount(0)
      await expect(vitamin).toHaveCount(0)
      await expect(dial.getByRole('button', { name: /^Water the plants(,|$)/ })).toBeVisible()
      const date = formatLocaleDate(tomorrowStr, language, { weekday: 'long', day: 'numeric', month: 'long' })
      await expect(page.locator('[data-toast-message]')).toHaveText(copy.moved(date))

      const record = (await (await page.request.get(`/api/habits/${id}`)).json()) as { frequencyUnit: string | null; frequencyQuantity: number | null }
      expect({ frequencyUnit: record.frequencyUnit, frequencyQuantity: record.frequencyQuantity }).toEqual({ frequencyUnit: 'Day', frequencyQuantity: 1 })
      for (const day of [tomorrowStr, dayAfterStr]) {
        const listed = (await (await page.request.get(`/api/habits?dateFrom=${day}&dateTo=${day}`)).json()) as { items: { title: string }[] }
        expect(listed.items.map((item) => item.title), day).toContain('Take the vitamin')
      }

      await page.getByRole('button', { name: copy.undo, exact: true }).click()
      await expect(vitamin).toBeVisible()
      const todays = (await (await page.request.get(`/api/habits?dateFrom=${todayStr}&dateTo=${todayStr}`)).json()) as { items: { title: string }[] }
      expect(todays.items.map((item) => item.title)).toContain('Take the vitamin')

      await page.getByRole('button', { name: words.dates.nextDay, exact: true }).click()
      await expect(vitamin).toBeVisible()
      await page.getByRole('button', { name: words.dates.nextDay, exact: true }).click()
      await expect(vitamin).toBeVisible()
    })

    test(`Reschedule with a later day open moves the turn of that day and keeps today, and undo gives that day back (${language})`, async ({ page, today }) => {
      test.setTimeout(180_000)
      const { words } = today
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const todayStr = formatAPIDate(new Date())
      const tomorrowStr = addDays(todayStr, 1)
      const firstAvailable = addDays(tomorrowStr, 1)
      const thirdStr = addDays(firstAvailable, 1)
      for (const data of [
        { title: 'Take the vitamin', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: todayStr },
        { title: 'Water the plants', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: todayStr },
      ]) expect((await page.request.post('/api/habits', { data })).ok()).toBe(true)
      const titlesOn = async (day: string) =>
        ((await (await page.request.get(`/api/habits?dateFrom=${day}&dateTo=${day}`)).json()) as { items: { title: string }[] }).items.map((item) => item.title)

      const dial = page.getByRole('list', { name: words.habits.sectionLabel, exact: true })
      const vitamin = dial.getByRole('button', { name: /^Take the vitamin(,|$)/ })
      const nextDay = page.getByRole('button', { name: words.dates.nextDay, exact: true })
      const previousDay = page.getByRole('button', { name: words.dates.previousDay, exact: true })
      await page.goto('/')
      await expect(vitamin).toBeVisible()
      await nextDay.click()
      await expect(vitamin).toBeVisible()
      await today.bringToFront('Take the vitamin')

      const sheet = page.getByRole('dialog', { name: copy.title })
      await page.getByRole('button', { name: words.habits.actions.reschedule, exact: true }).click()
      await expect(sheet).toBeVisible()
      await sheet.getByRole('button', { name: copy.pickDay, exact: true }).click()
      const calendar = page.getByRole('dialog', { name: words.common.selectDate })
      await expect(calendar).toBeVisible()
      await expect(calendar.locator(`button[data-day="${firstAvailable}"]`)).toBeEnabled()
      const targetDay = calendar.locator(`button[data-day="${thirdStr}"]`)
      if (await targetDay.count() === 0) await calendar.getByRole('button', { name: words.common.nextMonth, exact: true }).click()
      await expect(targetDay).toBeVisible()
      await targetDay.click()

      await expect(sheet).toHaveCount(0)
      await expect(vitamin).toHaveCount(0)
      const date = formatLocaleDate(thirdStr, language, { weekday: 'long', day: 'numeric', month: 'long' })
      await expect(page.locator('[data-toast-message]')).toHaveText(copy.moved(date))
      expect(await titlesOn(todayStr), 'today').toContain('Take the vitamin')
      expect(await titlesOn(tomorrowStr), 'tomorrow').not.toContain('Take the vitamin')
      expect(await titlesOn(firstAvailable), 'the day after tomorrow').not.toContain('Take the vitamin')
      expect(await titlesOn(thirdStr), 'the chosen day').toContain('Take the vitamin')

      await page.getByRole('button', { name: copy.undo, exact: true }).click()
      await expect(vitamin).toBeVisible()
      expect(await titlesOn(firstAvailable), 'the day after tomorrow after the undo').toContain('Take the vitamin')

      await today.bringToFront('Take the vitamin')
      await page.getByRole('button', { name: words.habits.actions.reschedule, exact: true }).click()
      await expect(sheet).toBeVisible()
      await sheet.getByRole('button', { name: formatLocaleDate(firstAvailable, language, { weekday: 'short', day: 'numeric', month: 'short' }), exact: true }).click()
      await expect(sheet).toHaveCount(0)
      await expect(vitamin).toHaveCount(0)
      await previousDay.click()
      await expect(vitamin).toBeVisible()
      await expect(dial.getByRole('button', { name: /^Water the plants(,|$)/ })).toBeVisible()
    })
  })
}
