import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

for (const [language, text] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ person: 'signed-out', language, viewport: { width: 360, height: 640 } })

    test('the habit that the onboarding creates ticks the first step of the first steps', async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const flow = text.onboarding.flow
      const email = `web${testInfo.parallelIndex}-pro@orbit.test`
      const request = page.context().request
      expect((await request.post('/api/auth/send-code', { data: { email, language } })).ok()).toBe(true)
      expect((await request.post('/api/auth/verify-code', { data: { email, code: '424242', language } })).ok()).toBe(true)
      expect((await request.post('/api/profile/reset')).ok()).toBe(true)
      expect((await request.put('/api/profile/language', { data: { language } })).ok()).toBe(true)
      await page.context().clearCookies()

      const importPrompt = page.getByRole('dialog').getByRole('button', { name: text.common.later, exact: true })
      await page.goto('/')
      for (let step = 0; step < 3; step += 1) await page.getByRole('button', { name: flow.continue, exact: true }).click()
      await page.getByRole('button', { name: flow.what.starterLabels.water }).click()
      await page.getByRole('button', { name: flow.create, exact: true }).click()
      await page.getByRole('button', { name: flow.continue, exact: true }).click()
      await page.getByRole('button', { name: flow.done.signIn, exact: true }).click()
      await page.getByPlaceholder(text.auth.emailPlaceholder).fill(email)
      await page.getByRole('button', { name: text.auth.onboarding.continue, exact: true }).click()
      await page.getByRole('textbox', { name: text.auth.verificationCode }).fill('424242')
      await page.getByRole('button', { name: text.auth.verify, exact: true }).click()

      const card = page.getByRole('region', { name: text.today.setupChecklist.title })
      await expect(async () => {
        if (await importPrompt.isVisible()) await importPrompt.click()
        const step = card.getByRole('listitem').filter({ hasText: text.today.setupChecklist.items.createHabit })
        await expect(step).toContainText(text.habits.completed, { timeout: 2_000 })
        await expect(card.getByRole('status')).toHaveText(/^1\D+3\D/, { timeout: 2_000 })
      }).toPass({ timeout: 60_000 })
    })
  })
}
