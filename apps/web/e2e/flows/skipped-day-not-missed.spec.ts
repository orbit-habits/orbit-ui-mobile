import { formatAPIDate } from '@orbit/shared/utils'
import { expect, test } from './support'

function dayOf(offset: number) {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return date
}

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language, viewport: { width: 360, height: 640 } })

    test(`a skipped day of a daily habit is not missed in the streak, the rate, the activity and the goal (${language})`, async ({ page, today }) => {
      test.setTimeout(180_000)
      const { words } = today
      const detail = words.habits.detail
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const created = await page.request.post('/api/habits', { data: { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: formatAPIDate(dayOf(-4)) } })
      expect(created.ok(), await created.text()).toBe(true)
      const id = ((await created.json()) as { id: string }).id
      for (const offset of [-4, -3, -1]) {
        const logged = await page.request.post(`/api/habits/${id}/log`, { data: { date: formatAPIDate(dayOf(offset)) } })
        expect(logged.ok(), await logged.text()).toBe(true)
      }
      const goal = await page.request.post('/api/goals', { data: { title: 'Walk a week', targetValue: 7, unit: 'days', type: 'Streak', habitIds: [id] } })
      expect(goal.ok(), await goal.text()).toBe(true)

      await page.goto(`/?date=${formatAPIDate(dayOf(-2))}`)
      await expect(today.log('Walk')).toBeVisible()
      const skipped = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === `/api/habits/${id}/skip`)
      await page.getByRole('button', { name: words.habits.actions.skip, exact: true }).click()
      expect((await skipped).ok()).toBe(true)
      await expect(today.log('Walk')).toHaveCount(0)

      await page.goto(`/habits/${id}`)
      const stat = (label: string, value: string) => page.locator('[data-habit-detail-stat-card] dl > div')
        .filter({ has: page.locator('dt').getByText(label, { exact: true }) })
        .filter({ has: page.locator('dd').getByText(value, { exact: true }) })
      await expect(stat(detail.currentStreak, '3')).toBeVisible({ timeout: 45_000 })
      await expect(stat(detail.longestStreak, '3')).toBeVisible()
      await expect(stat(detail.monthlyRate, '100%')).toBeVisible()

      const activity = `${detail.history}: ${detail.currentStreak.toLowerCase()} 3, ${detail.longestStreak.toLowerCase()} 3, ${detail.monthlyRate.toLowerCase()} 100%`
      await page.getByRole('button', { name: activity, exact: true }).click()
      const dayLabel = (offset: number) => new Intl.DateTimeFormat(language, { dateStyle: 'full' }).format(dayOf(offset))
      const skippedDay = page.locator(`[aria-label^="${dayLabel(-2)}, "]`)
      await expect(skippedDay).toHaveAttribute('aria-label', new RegExp(`^${dayLabel(-2)}, ${detail.notScheduledWord}`))
      await expect(page.locator(`[aria-label*=", ${detail.missedWord}"]`)).toHaveCount(0)
      await page.screenshot({ path: test.info().outputPath('activity.png') })

      await page.goto('/progress/goals')
      await expect(page.getByText('Walk a week', { exact: true })).toBeVisible()
      const lane = page.getByRole('button', { name: /^Walk a week\. 3 \/ 7 days\./ })
      await expect(lane.getByText(/^3 \/ 7 days\s*$/)).toBeVisible()
      await page.screenshot({ path: test.info().outputPath('goals.png'), fullPage: true })
    })
  })
}
