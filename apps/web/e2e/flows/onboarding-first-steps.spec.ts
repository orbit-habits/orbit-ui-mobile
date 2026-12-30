import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support'

function firstSession(page: Page) {
  const events: Record<string, unknown>[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname !== '/ingest/i/v0/e/' || request.method() !== 'POST') return
    const body = request.postDataJSON()
    if (body.event === 'first_session_v2') events.push(body.properties)
  })
  return events
}

type Words = typeof en

async function readIntro(page: Page, text: Words) {
  const flow = text.onboarding.flow
  const intro = flow.guided.intro
  const dialog = page.getByRole('dialog')
  for (const slide of [intro.talk, intro.routine, intro.restart]) {
    await expect(dialog.getByText(slide.body, { exact: true })).toBeVisible({ timeout: 60_000 })
    await dialog.getByRole('button', { name: flow.continue, exact: true }).click()
  }
}

async function closeLateLevelMessage(page: Page, text: Words) {
  const level = page.getByRole('region', { name: text.celebration.level.line.split('{level}')[0] })
  await page.addLocatorHandler(level, async (message) => {
    await message.getByRole('button', { name: text.celebration.close, exact: true }).click()
  })
}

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
    if (await prompt.isVisible()) await prompt.click({ timeout: 1_000 }).catch(() => null)
  }
}

for (const [language, text] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ person: 'signed-out', language, viewport: { width: 360, height: 640 } })

    test('a cancelled provider and an expired email link give different results', async ({ page }) => {
      test.setTimeout(180_000)
      const events = firstSession(page)
      await page.goto('/')
      await page.getByRole('button', { name: text.onboarding.flow.guided.intro.skip }).click()
      await page.getByRole('button', { name: text.onboarding.flow.what.haveAccount, exact: true }).click()
      await expect(page.getByPlaceholder(text.auth.emailPlaceholder)).toBeVisible()
      // WHY: the local provider has no live credentials. https://github.com/orbit-habits/orbit-tickets/issues/3251
      await page.getByRole('button', { name: text.auth.signInWithGoogle, exact: true }).click()
      await page.waitForURL(url => url.pathname === '/api/auth/google/start')
      await page.goto('/auth-callback?error=access_denied')
      await expect(page.getByPlaceholder(text.auth.emailPlaceholder)).toBeVisible()
      await page.goto('/login?email=expired%40orbit.test&code=123456')
      await expect(page.getByText(text.auth.line.codeExpired, { exact: true })).toBeVisible()
      await expect.poll(() => events.filter(e => e.stage === 'challenge_result').map(e => [e.provider, e.result]))
        .toEqual([['google', 'cancelled'], ['magic_code', 'expired']])
      expect(events.map(e => [e.stage, e.provider])).toEqual([
        ['first_open', undefined], ['screen_visible', undefined], ['provider_selected', 'google'],
        ['challenge_result', 'google'], ['provider_selected', 'magic_code'], ['challenge_result', 'magic_code'],
      ])
      expect(JSON.stringify(events.map(({ distinct_id: _id, ...event }) => event))).not.toMatch(/expired@|123456|access_denied|auth-callback/)
    })

    test('the habit that the onboarding creates ticks the first step of the first steps', async ({ page, today }, testInfo) => {
      test.setTimeout(180_000)
      const events = firstSession(page)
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
      await readIntro(page, text)
      await page.getByRole('button', { name: flow.what.starterLabels.water }).click()
      await page.getByRole('button', { name: flow.create, exact: true }).click()
      await page.getByRole('button', { name: flow.continue, exact: true }).click()
      await page.getByRole('button', { name: flow.done.signIn, exact: true }).click()
      await expect(page.getByPlaceholder(text.auth.emailPlaceholder)).toBeVisible()
      await page.reload()
      await page.getByPlaceholder(text.auth.emailPlaceholder).fill(email)
      await page.getByRole('button', { name: text.auth.onboarding.continue, exact: true }).click()
      const code = page.getByRole('textbox', { name: text.auth.verificationCode })
      await code.fill('111111')
      await expect(page.getByText(/That code does not match|Código incorreto/).first()).toBeVisible()
      await code.fill('424242')

      const { createStep, logStep, doneCount } = firstSteps(page, text)
      await expect(async () => {
        await clearPrompts([calendarPrompt, importPrompt, marketingPrompt])
        await expect(createStep).toContainText(text.habits.statusDot.done, { timeout: 2_000 })
        await expect(doneCount).toHaveCount(1, { timeout: 2_000 })
      }).toPass({ timeout: 60_000 })

      expect(events.map(e => [e.stage, e.result])).toEqual([
        ['first_open', undefined], ['draft_ready', undefined], ['screen_visible', undefined],
        ['draft_restored', 'resume'], ['provider_selected', undefined],
        ['challenge_result', 'rejected'], ['challenge_result', 'success'],
        ['auth_success', undefined], ['save_result', 'success'], ['draft_restored', 'saved'],
      ])
      expect(new Set(events.map(e => e.distinct_id)).size).toBe(1)
      for (const [index, event] of events.entries()) {
        expect(event).toMatchObject({ version: 2, platform: 'web', locale: language, sequence: index + 1,
          build: expect.any(String), elapsed_bucket: expect.any(String), $process_person_profile: false })
        if (event.stage === 'provider_selected') expect(event.provider).toBe('magic_code')
      }
      for (const event of events) {
        expect(Object.keys(event).every(key => [
          'stage', 'provider', 'result', 'version', 'distinct_id', '$process_person_profile', '$geoip_disable',
          'platform', 'build', 'locale', 'elapsed_bucket', 'sequence', 'token',
        ].includes(key))).toBe(true)
      }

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
      await closeLateLevelMessage(page, text)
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
      await readIntro(page, text)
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

      const { createStep, logStep, doneCount } = firstSteps(page, text)
      await expect(async () => {
        await clearPrompts([calendarPrompt, importPrompt, marketingPrompt])
        await expect(today.doneMoment()).toBeVisible({ timeout: 2_000 })
      }).toPass({ timeout: 60_000 })
      await closeLateLevelMessage(page, text)
      await today.seeDay()
      await expect(createStep).toContainText(text.habits.statusDot.done)
      await expect(logStep).toContainText(text.habits.statusDot.done)
      await expect(doneCount).toHaveCount(2)
    })
  })
}
