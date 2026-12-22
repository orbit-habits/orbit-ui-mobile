import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createSmokeHabit } from '../support/smoke-adapters'
import { expect, test } from './support'

for (const [language, text] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ person: 'pro', language, viewport: { width: 360, height: 640 } })

    test('bulk logging habits on Today ticks the log-a-habit step of the first steps', async ({ page }) => {
      test.setTimeout(120_000)
      const labels = text.onboarding.flow.what.starterLabels
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)

      await page.goto('/')
      await createSmokeHabit(page, labels.water, 'habit')
      await createSmokeHabit(page, labels.read, 'habit')

      const card = page.getByRole('region', { name: text.today.setupChecklist.title })
      const createStep = card.getByRole('listitem').filter({ hasText: text.today.setupChecklist.items.createHabit })
      const logStep = card.getByRole('listitem').filter({ hasText: text.today.setupChecklist.items.logHabit })
      await expect(createStep).toContainText(text.habits.completed)
      await expect(card.getByRole('status')).toHaveText(/^1\D+3\D/)

      const profileBeforeLog = (await (await page.request.get('/api/profile')).json()) as {
        hasCreatedFirstHabit: boolean
        hasLoggedFirstHabit: boolean
      }
      expect(profileBeforeLog.hasCreatedFirstHabit).toBe(true)
      expect(profileBeforeLog.hasLoggedFirstHabit).toBe(false)

      const rows = page.locator('[data-testid="habit-row"]')
      await expect(rows).toHaveCount(2)
      await rows.first().locator('[data-habit-row-control="menu"]').click()
      await page.getByRole('menuitem', { name: text.common.select, exact: true }).click()
      await page.getByRole('button', { name: text.common.selectAll, exact: true }).click()
      await page.getByRole('button', { name: text.habits.bulkBar.log, exact: true }).click()

      await expect(createStep).toContainText(text.habits.completed)
      await expect(logStep).toContainText(text.habits.completed, { timeout: 10_000 })
      await expect(card.getByRole('status')).toHaveText(/^2\D+3\D/)

      const profileAfterLog = (await (await page.request.get('/api/profile')).json()) as {
        hasCreatedFirstHabit: boolean
        hasLoggedFirstHabit: boolean
      }
      expect(profileAfterLog.hasCreatedFirstHabit).toBe(true)
      expect(profileAfterLog.hasLoggedFirstHabit).toBe(true)
    })
  })
}
