import type { Route } from '@playwright/test'
import { formatAPIDate, formatLocaleDayMonth, parseAPIDate } from '@orbit/shared/utils'
import { expect, test } from './support'

function dayOf(offset: number) {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return formatAPIDate(date)
}

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language, viewport: { width: 360, height: 640 } })

    test(`after Previous day, Today shows no row of the old day while the new day loads, and a tap logs the day of the URL (${language})`, async ({ page, today }) => {
      test.setTimeout(180_000)
      const { words } = today
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const created = await page.request.post('/api/habits', { data: { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: dayOf(-3) } })
      expect(created.ok(), await created.text()).toBe(true)

      const yesterday = dayOf(-1)
      const held: Route[] = []
      let holding = true
      await page.route(/\/api\/habits(\?.*)?$/, async (route) => {
        const url = new URL(route.request().url())
        if (holding && route.request().method() === 'GET' && url.searchParams.get('dateFrom') === yesterday) held.push(route)
        else await route.fallback()
      })
      const logDates: string[] = []
      page.on('request', (request) => {
        if (request.method() === 'POST' && /\/api\/habits\/[^/]+\/log$/.test(new URL(request.url()).pathname)) logDates.push((request.postDataJSON() as { date: string }).date)
      })

      await page.goto('/')
      await expect(today.log('Walk')).toBeVisible()
      await expect.poll(() => held.length).toBeGreaterThan(0)

      await page.getByRole('button', { name: words.dates.previousDay, exact: true }).click()
      expect(new URL(page.url()).searchParams.get('date')).toBe(yesterday)
      expect(await today.log('Walk').count(), 'a row of the old day under the URL of the new day').toBe(0)
      const dayRow = page.locator('.k-daytop').first()
      await expect(dayRow).toHaveText(formatLocaleDayMonth(parseAPIDate(yesterday), language))
      await expect(dayRow).not.toHaveText(formatLocaleDayMonth(parseAPIDate(dayOf(0)), language))
      await expect(page.getByRole('progressbar', { name: words.common.loading, exact: true })).toBeVisible()

      holding = false
      for (const route of held.splice(0)) await route.fallback()
      await today.log('Walk').click()
      await expect.poll(() => logDates).toEqual([yesterday])
    })
  })
}
