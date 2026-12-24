import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support'

type Words = typeof en

function firstSteps(page: Page, text: Words) {
  const list = page.getByRole('list', { name: text.habits.sectionLabel, exact: true }).getByRole('button')
  const names = Object.values(text.today.setupChecklist.items)
  const step = (name: string) => list.filter({ hasText: name })
  return {
    createStep: step(text.today.setupChecklist.items.createHabit),
    logStep: step(text.today.setupChecklist.items.logHabit),
    doneCount: list.filter({ hasText: new RegExp(`^(${names.join('|')}), ${text.habits.statusDot.done}$`) }),
  }
}

// WHY: a prompt can close between the check and the click, so a click that finds no button is not a failure. https://playwright.dev/docs/api/class-locator#locator-click
async function clearPrompts(prompts: Locator[]) {
  for (const prompt of prompts) {
    if (await prompt.isVisible()) await prompt.click({ timeout: 1_000 }).catch(() => undefined)
  }
}

for (const [language, text] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ person: 'signed-out', language, viewport: { width: 360, height: 640 } })

    test('the habit that the onboarding creates ticks the first step of the first steps', async ({ page, today }, testInfo) => {
      test.setTimeout(180_000)
      const flow = text.onboarding.flow
      const email = `web${testInfo.parallelIndex}-pro@orbit.test`
      const request = page.context().request
      expect((await request.post('/api/auth/send-code', { data: { email, language } })).ok()).toBe(true)
      expect((await request.post('/api/auth/verify-code', { data: { email, code: '424242', language } })).ok()).toBe(true)
      expect((await request.post('/api/profile/reset')).ok()).toBe(true)
      expect((await request.put('/api/profile/language', { data: { language } })).ok()).toBe(true)
      expect((await request.put('/api/profile/marketing-consent', { data: { enabled: false } })).ok()).toBe(true)
      await page.context().clearCookies()

      const calendarPrompt = page.getByRole('dialog').getByRole('button', { name: text.common.later, exact: true })
      const importPrompt = page.getByRole('dialog').getByRole('button', { name: text.onboarding.wizard.importNotNow, exact: true })
      const marketingPrompt = page.getByRole('dialog').getByRole('button', { name: text.marketingConsent.prompt.decline, exact: true })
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

      const { createStep, logStep, doneCount } = firstSteps(page, text)
      await expect(async () => {
        await clearPrompts([calendarPrompt, importPrompt, marketingPrompt])
        await expect(createStep).toContainText(text.habits.statusDot.done, { timeout: 2_000 })
        await expect(doneCount).toHaveCount(1, { timeout: 2_000 })
      }).toPass({ timeout: 60_000 })

      const profileBeforeLog = (await (await request.get('/api/profile')).json()) as {
        hasCreatedFirstHabit: boolean
        hasLoggedFirstHabit: boolean
      }
      expect(profileBeforeLog.hasCreatedFirstHabit).toBe(true)
      expect(profileBeforeLog.hasLoggedFirstHabit).toBe(false)

      const logButton = today.log(flow.what.starterLabels.water)
      await expect(async () => {
        await clearPrompts([calendarPrompt, importPrompt, marketingPrompt])
        if (await logButton.isVisible()) await logButton.click({ timeout: 1_000 })
        await expect(today.doneMoment()).toBeVisible({ timeout: 2_000 })
      }).toPass({ timeout: 60_000 })
      await today.seeDay()
      await expect(createStep).toContainText(text.habits.statusDot.done)
      await expect(logStep).toContainText(text.habits.statusDot.done)
      await expect(doneCount).toHaveCount(2)

      const profileAfterLog = (await (await request.get('/api/profile')).json()) as {
        hasCreatedFirstHabit: boolean
        hasLoggedFirstHabit: boolean
      }
      expect(profileAfterLog.hasCreatedFirstHabit).toBe(true)
      expect(profileAfterLog.hasLoggedFirstHabit).toBe(true)
    })

    test('a first log in the onboarding also ticks the log-a-habit step of the first steps', async ({ page, today }, testInfo) => {
      test.setTimeout(180_000)
      const flow = text.onboarding.flow
      const email = `web${testInfo.parallelIndex}-pro@orbit.test`
      const request = page.context().request
      expect((await request.post('/api/auth/send-code', { data: { email, language } })).ok()).toBe(true)
      expect((await request.post('/api/auth/verify-code', { data: { email, code: '424242', language } })).ok()).toBe(true)
      expect((await request.post('/api/profile/reset')).ok()).toBe(true)
      expect((await request.put('/api/profile/language', { data: { language } })).ok()).toBe(true)
      await page.context().clearCookies()

      const calendarPrompt = page.getByRole('dialog').getByRole('button', { name: text.common.later, exact: true })
      const importPrompt = page.getByRole('dialog').getByRole('button', { name: text.onboarding.wizard.importNotNow, exact: true })
      const marketingPrompt = page.getByRole('dialog').getByRole('button', { name: text.marketingConsent.prompt.decline, exact: true })
      await page.goto('/')
      for (let step = 0; step < 3; step += 1) await page.getByRole('button', { name: flow.continue, exact: true }).click()
      await page.getByRole('button', { name: flow.what.starterLabels.water }).click()
      await page.getByRole('button', { name: flow.create, exact: true }).click()
      await page.getByRole('button', { name: flow.continue, exact: true }).click()
      await page.getByRole('button', { name: flow.done.signIn, exact: true }).click()
      await expect(page.getByPlaceholder(text.auth.emailPlaceholder)).toBeVisible()

      await page.evaluate(() => {
        const stored = localStorage.getItem('orbit-onboarding-draft')
        if (!stored) throw new Error('Expected onboarding draft in localStorage')
        const parsed = JSON.parse(stored) as { state: { firstLog: { habitIndex: number; date: string } | null } }
        parsed.state.firstLog = { habitIndex: 0, date: new Date().toLocaleDateString('en-CA') }
        localStorage.setItem('orbit-onboarding-draft', JSON.stringify(parsed))
      })
      await page.reload()

      await page.getByPlaceholder(text.auth.emailPlaceholder).fill(email)
      await page.getByRole('button', { name: text.auth.onboarding.continue, exact: true }).click()
      await page.getByRole('textbox', { name: text.auth.verificationCode }).fill('424242')
      await page.getByRole('button', { name: text.auth.verify, exact: true }).click()

      const { createStep, logStep, doneCount } = firstSteps(page, text)
      await expect(async () => {
        await clearPrompts([calendarPrompt, importPrompt, marketingPrompt])
        await expect(today.doneMoment()).toBeVisible({ timeout: 2_000 })
      }).toPass({ timeout: 60_000 })
      await today.seeDay()
      await expect(createStep).toContainText(text.habits.statusDot.done)
      await expect(logStep).toContainText(text.habits.statusDot.done)
      await expect(doneCount).toHaveCount(2)
    })
  })
}
