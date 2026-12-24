import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })
test.setTimeout(120_000)

const PLUS_MARK = { x: 42, y: 25 }
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

for (const [language, words] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`a person with habits on other days creates one from an empty Today at the width of a phone (${language})`, async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const tomorrow = new Date(Date.now() + 86_400_000).getDay()
      const created = await page.request.post('/api/habits', {
        data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1, days: [WEEKDAYS[tomorrow]] },
      })
      expect(created.ok()).toBe(true)

      await page.goto('/')
      await expect(page.getByText(words.habits.nothingOpen)).toBeVisible()
      await page.waitForLoadState('networkidle')
      const create = page.getByRole('button', { name: words.nav.createHabit, exact: true })
      await expect(create).toBeVisible()
      await page.screenshot({ path: `test-results/create-on-empty-day-${language}.png` })

      await create.click({ position: PLUS_MARK })
      await expect(page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true })).toBeVisible({ timeout: 60_000 })
    })
  })
}
