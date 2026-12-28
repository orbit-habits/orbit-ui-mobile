import { formatAPIDate } from '@orbit/shared/utils'
import { expect, test } from './support'

function dayOf(offset: number) {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return formatAPIDate(date)
}

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language, viewport: { width: 360, height: 640 } })

    test(`a check today keeps each missed day, and a missed day takes its log late (${language})`, async ({ page, today }) => {
      test.setTimeout(180_000)
      const { words } = today
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const ids: Record<string, string> = {}
      for (const title of ['Walk', 'Read']) {
        const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: dayOf(-3) } })
        expect(created.ok(), await created.text()).toBe(true)
        ids[title] = ((await created.json()) as { id: string }).id
      }
      const readYesterday = await page.request.post(`/api/habits/${ids.Read}/log`, { data: { date: dayOf(-1) } })
      expect(readYesterday.ok(), await readYesterday.text()).toBe(true)

      await page.goto('/')
      await today.log('Walk').click()
      await today.closeCelebrations()
      await expect(today.log('Walk')).toHaveCount(0)

      const previousDay = page.getByRole('button', { name: words.dates.previousDay, exact: true })
      await previousDay.click()
      await expect(page).toHaveURL(new RegExp(`date=${dayOf(-1)}`))
      await expect(today.log('Read')).toHaveCount(0)
      await previousDay.click()
      await expect(page).toHaveURL(new RegExp(`date=${dayOf(-2)}`))
      await expect(today.log('Read')).toBeVisible()
      const doneOfTwo = page.getByText(language === 'en' ? '1 of 2' : '1 de 2', { exact: true })
      await expect(page.getByText(language === 'en' ? '0 of 2' : '0 de 2', { exact: true })).toBeVisible()
      await today.log('Walk').click()
      await expect(doneOfTwo).toBeVisible()
      await expect(today.log('Walk')).toHaveCount(0)

      await page.reload()
      await expect(doneOfTwo).toBeVisible()
      await expect(today.log('Read')).toBeVisible()
      await expect(today.log('Walk')).toHaveCount(0)

      await previousDay.click()
      await expect(page).toHaveURL(new RegExp(`date=${dayOf(-3)}`))
      await expect(today.log('Walk')).toBeVisible()
      await expect(today.log('Read')).toBeVisible()

      const missed = dayOf(-3)
      await page.goto('/calendar')
      await expect(page.getByTestId('calendar-grid')).toBeVisible()
      if (missed.slice(0, 7) !== dayOf(0).slice(0, 7)) await page.getByRole('button', { name: words.common.previousMonth, exact: true }).click()
      await page.locator(`[data-calendar-date="${missed}"]`).click()
      const agenda = page.getByRole('main')
      await expect(agenda.getByText('Walk', { exact: true })).toBeVisible()
      await expect(agenda.getByText('Read', { exact: true })).toBeVisible()
    })
  })
}
