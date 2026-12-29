import { expect, test, WORDS } from './support'

const AVOID = 'Late night snacks'
const KEEP = 'Morning stretch'

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(`in ${language} at 360 by 640`, () => {
    test.use({ person: 'pro', viewport: { width: 360, height: 640 }, language })

    test('one thing keeps one name on Today, the habit, the calendar and the streak', async ({ page }) => {
      test.setTimeout(300_000)
      const words = WORDS[language]
      const dueDate = new Date().toLocaleDateString('en-CA')
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const avoid = await page.request.post('/api/habits', { data: { title: AVOID, isBadHabit: true, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate } })
      expect(avoid.ok()).toBe(true)
      const { id: avoidId } = (await avoid.json()) as { id: string }
      const keep = await page.request.post('/api/habits', { data: { title: KEEP, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate } })
      expect(keep.ok()).toBe(true)
      const { id: keepId } = (await keep.json()) as { id: string }
      expect((await page.request.post(`/api/habits/${keepId}/log`, { data: {} })).ok()).toBe(true)

      await page.goto(`/habits/${avoidId}`)
      const heading = page.getByRole('heading', { level: 1 })
      await expect(heading).toHaveText(/\d/, { timeout: 90_000 })
      const onPage = (await heading.textContent())!.trim()
      await page.goto('/')
      const fact = page.locator(`[data-habit-id="${avoidId}"] [data-fact="clean"]`)
      await expect(fact).toBeAttached({ timeout: 90_000 })
      await expect(fact).toHaveText(onPage)
      const cut = await fact.evaluate((node) => {
        const text = node.querySelector('span:not(.sr-only)') as HTMLElement
        return text.scrollWidth > text.clientWidth + 1
      })
      expect(cut).toBe(false)

      await page.goto('/calendar')
      await expect(page.getByText(words.calendar.totalLogs, { exact: true }).first()).toBeVisible({ timeout: 90_000 })
      await expect(page.getByText(words.calendar.bestStreak, { exact: true }).first()).toBeVisible()
      await expect(page.getByText(words.progressScreen.streak.longest, { exact: true })).toHaveCount(0)

      await page.goto('/progress/streak')
      await expect(page.getByText(words.progressScreen.streak.longest, { exact: true }).first()).toBeVisible({ timeout: 90_000 })
      if (language === 'pt-BR') await expect(page.getByText(/Nível/)).toHaveCount(0)
      const row = page.getByRole('button').filter({ hasText: words.progressScreen.streak.freezes })
      await row.click()
      const sheet = page.getByRole('dialog')
      await expect(sheet).toBeVisible()
      await expect(sheet.getByRole('heading').first()).toHaveText(words.progressScreen.streak.freezes)
      await expect(page.getByRole('dialog', { name: words.progressScreen.streak.freezes })).toBeVisible()
    })
  })
}
