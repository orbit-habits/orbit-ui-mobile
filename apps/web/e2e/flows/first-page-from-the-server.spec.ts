import type { Page } from '@playwright/test'
import { expect, test, WORDS } from './support'

const DONE_COOKIE = 'orbit_onboarding_done'
const INVITATION = 'ABC123'

function title(page: Page, words: string) {
  return page.getByRole('heading', { level: 1, name: words.replace('|', ' '), exact: true })
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function markFirstUseDone(page: Page, baseURL: string | undefined) {
  await page.context().addCookies([{ name: DONE_COOKIE, value: '1', url: baseURL! }])
}

for (const language of ['en', 'pt-BR'] as const) {
  const words = WORDS[language]
  const intro = words.onboarding.flow.guided.intro

  test.describe(`${language}, with scripts turned off`, () => {
    test.use({ person: 'signed-out', language, javaScriptEnabled: false })

    test('a new browser reads the first slide in the HTML of / and /login', async ({ page }) => {
      for (const path of ['/', '/login']) {
        await page.goto(path)
        await expect(page).toHaveURL(/\/onboarding$/)
        await expect(title(page, intro.talk.title)).toBeVisible()
        await expect(page.getByText(intro.talk.body, { exact: true })).toBeVisible()
        await expect(button(page, words.onboarding.flow.continue)).toBeVisible()
        await expect(button(page, intro.skip)).toBeVisible()
        await expect(title(page, words.onboarding.flow.sentence.wideTitle)).toHaveCount(0)
      }
      await page.setViewportSize({ width: 1280, height: 800 })
      await expect(title(page, words.onboarding.flow.sentence.wideTitle)).toBeVisible()
      await expect(button(page, words.onboarding.flow.what.haveAccount)).toBeVisible()
      await expect(title(page, intro.talk.title)).toHaveCount(0)
    })

    test('a browser that finished the first use reads the sign-in in the HTML of / and /login', async ({ page, baseURL }) => {
      await markFirstUseDone(page, baseURL)
      for (const path of ['/', '/login']) {
        await page.goto(path)
        await expect(page).toHaveURL(path === '/' ? /\/login\?returnUrl=%2F$/ : /\/login$/)
        await expect(title(page, words.auth.email)).toBeVisible()
        await expect(page.getByRole('textbox', { name: words.auth.email, exact: true })).toBeVisible()
        await expect(button(page, words.auth.sendCode)).toBeVisible()
        await expect(button(page, words.auth.signInWithGoogle)).toBeVisible()
      }
    })
  })
}

test.describe('with scripts on', () => {
  const words = WORDS.en
  const intro = words.onboarding.flow.guided.intro
  test.use({ person: 'signed-out', language: 'en' })

  test('a new browser walks the first use to the sign-in and never asks for a profile', async ({ page }) => {
    const flow = words.onboarding.flow
    const profileAsks: string[] = []
    const refusals: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/profile')) profileAsks.push(`${request.method()} ${request.url()}`)
    })
    page.on('console', (message) => {
      if (message.type() === 'error' && message.text().includes('401')) refusals.push(`${message.text()} ${message.location().url}`)
    })
    await page.setViewportSize({ width: 360, height: 640 })
    await page.goto('/')
    await expect(page).toHaveURL(/\/onboarding$/)
    await expect(title(page, intro.talk.title)).toBeVisible()
    for (let step = 0; step < 3; step += 1) await button(page, flow.continue).click()
    await page.getByRole('button', { name: flow.what.starterLabels.water }).click()
    await button(page, flow.create).click()
    await button(page, flow.continue).click()
    await button(page, flow.done.signIn).click()
    await expect(page.getByPlaceholder(words.auth.emailPlaceholder)).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(profileAsks).toEqual([])
    expect(refusals).toEqual([])
  })

  test('an invitation link opens the invitation, then the first slide', async ({ page }) => {
    await page.goto(`/login?ref=${INVITATION}`)
    await expect(page).toHaveURL(new RegExp(`/onboarding\\?ref=${INVITATION}$`))
    await expect(title(page, words.referral.loginTitle)).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: words.onboarding.flow.continue, exact: true }).click()
    await expect(title(page, intro.talk.title)).toBeVisible()
  })

  test('an inner page with no session keeps its returnUrl through the first use to the sign-in', async ({ page }) => {
    await page.goto('/profile')
    await expect(page).toHaveURL(/\/onboarding\?returnUrl=%2Fprofile$/)
    await page.getByRole('dialog').getByRole('button', { name: intro.skip, exact: true }).click()
    await page.getByRole('button', { name: words.onboarding.flow.what.haveAccount, exact: true }).click()
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fprofile$/)
    await expect(title(page, words.auth.email)).toBeVisible()
    expect((await page.context().cookies()).find((cookie) => cookie.name === DONE_COOKIE)?.value).toBe('1')
  })

  test('a browser that finished the first use before the cookie gets the sign-in and the cookie', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('orbit-onboarding-draft', JSON.stringify({ state: { onboardingLocallyDone: true }, version: 3 }))
    })
    await page.goto('/login')
    await expect(page).toHaveURL(/\/login$/)
    await expect(title(page, words.auth.email)).toBeVisible()
    expect((await page.context().cookies()).find((cookie) => cookie.name === DONE_COOKIE)?.value).toBe('1')
    await page.goto('/')
    await expect(page).toHaveURL(/\/login\?returnUrl=%2F$/)
    await expect(title(page, words.auth.email)).toBeVisible()
  })

  test('a press on Continue that comes before the scripts opens the next slide', async ({ page }) => {
    let held = true
    await page.route(/\/_next\/static\/.*\.js/, async (route) => {
      if (held) await new Promise((resolve) => setTimeout(resolve, 3_000))
      await route.continue()
    })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await button(page, words.onboarding.flow.continue).click()
    held = false
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 })
    await expect(title(page, intro.routine.title)).toBeVisible()
  })
})
