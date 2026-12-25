import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createSmokeHabit } from '../support/smoke-adapters'
import { expect, test } from './support'

for (const [language, text] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ person: 'pro', language, viewport: { width: 360, height: 640 } })

    test('bulk logging habits on Today ticks the log-a-habit step of the first steps', async ({ page, today }) => {
      test.setTimeout(200_000)
      const labels = text.onboarding.flow.what.starterLabels
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)

      await page.goto('/')
      await createSmokeHabit(page, labels.water, 'habit')
      await createSmokeHabit(page, labels.read, 'habit')

      const steps = page.getByRole('list', { name: text.habits.sectionLabel, exact: true })
      const stepNamed = (key: keyof typeof text.today.setupChecklist.items, done: boolean) =>
        steps.getByRole('button', { name: `${text.today.setupChecklist.items[key]}${done ? `, ${text.habits.statusDot.done}` : ''}`, exact: true })
      await expect(stepNamed('createHabit', true)).toBeVisible()
      await expect(stepNamed('logHabit', false)).toBeVisible()
      await expect(stepNamed('tryAstra', false)).toBeVisible()

      const profileBeforeLog = (await (await page.request.get('/api/profile')).json()) as {
        hasCreatedFirstHabit: boolean
        hasLoggedFirstHabit: boolean
      }
      expect(profileBeforeLog.hasCreatedFirstHabit).toBe(true)
      expect(profileBeforeLog.hasLoggedFirstHabit).toBe(false)

      await today.selectAll()
      await page.getByRole('button', { name: text.habits.bulkBar.log, exact: true }).click()

      await today.seeDay()
      await expect(stepNamed('createHabit', true)).toBeVisible()
      await expect(stepNamed('logHabit', true)).toBeVisible({ timeout: 10_000 })
      await expect(stepNamed('tryAstra', false)).toBeVisible()

      const profileAfterLog = (await (await page.request.get('/api/profile')).json()) as {
        hasCreatedFirstHabit: boolean
        hasLoggedFirstHabit: boolean
      }
      expect(profileAfterLog.hasCreatedFirstHabit).toBe(true)
      expect(profileAfterLog.hasLoggedFirstHabit).toBe(true)
    })
  })
}
