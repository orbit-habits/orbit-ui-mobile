import type { Page } from '@playwright/test'
import { expect, test, WORDS } from './support'

// WHY: the full-screen failure names what failed in each language, never only "Something went wrong". https://github.com/orbit-habits/orbit-tickets/issues/3235
const SAYS = {
  'pt-BR': { title: 'O pedido não foi concluído', vague: /Algo deu errado/ },
  en: { title: 'The request did not finish', vague: /Something went wrong/ },
} as const

const isProfile = (url: URL) => url.pathname === '/api/profile'

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' })
})

async function answerProfileWith(page: Page, change: Record<string, unknown>) {
  await page.route(isProfile, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    return route.fulfill({ response, json: { ...(await response.json()), ...change } })
  })
}

// WHY: a name that is not text makes the page shell throw while it renders, so the error boundary shows the full-screen failure. https://nextjs.org/docs/app/api-reference/file-conventions/error
const BROKEN_PROFILE = { name: 1 }

for (const language of ['pt-BR', 'en'] as const) {
  test.describe(`${language}: a page that breaks names what failed`, () => {
    test.use({ language })
    const words = WORDS[language]
    const says = SAYS[language]

    test('the failure screen says the request did not finish', async ({ page }) => {
      test.setTimeout(180_000)
      await page.setViewportSize({ width: 360, height: 640 })
      await answerProfileWith(page, BROKEN_PROFILE)
      await page.goto('/progress')

      const failure = page.locator('[data-state="failure"]')
      await expect(failure.getByRole('heading', { name: says.title })).toBeVisible({ timeout: 60_000 })
      await expect(failure.getByRole('heading')).toHaveText(new RegExp(says.title.replace(/ (?=\S+$)/, '\\s*')))
      await expect(failure).not.toContainText(says.vague)
      await expect(failure).toContainText(words.errorScreen.body)

      await expect(failure.getByRole('button', { name: words.errorScreen.retry, exact: true })).toBeVisible()
    })

    test('try again brings the page back once the answers are good again', async ({ page }) => {
      test.setTimeout(180_000)
      await page.setViewportSize({ width: 360, height: 640 })
      // WHY: one bad profile answer crashes the page and the next answers are good, so Try again must read the profile again instead of drawing the page from the bad copy. https://github.com/orbit-habits/orbit-tickets/issues/3236
      await answerProfileWith(page, BROKEN_PROFILE)
      await page.goto('/progress')

      const failure = page.locator('[data-state="failure"]')
      await expect(failure.getByRole('heading', { name: says.title })).toBeVisible({ timeout: 60_000 })
      await page.unrouteAll({ behavior: 'wait' })
      // WHY: the dev server lays its error overlay over the page and takes the clicks. A person on the built app never sees it. https://nextjs.org/docs/app/api-reference/config/next-config-js/devIndicators
      await page.evaluate(() => document.querySelectorAll('nextjs-portal').forEach((overlay) => overlay.remove()))

      await failure.getByRole('button', { name: words.errorScreen.retry, exact: true }).click()
      await expect(failure).toHaveCount(0, { timeout: 15_000 })
      await expect(page.getByRole('heading', { level: 1, name: words.nav.progress, exact: true })).toBeVisible({ timeout: 15_000 })
    })
  })
}

test.describe('en: a profile with no name', () => {
  test('the shell shows the start of the email in place of the name', async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await answerProfileWith(page, { name: null })
    await page.goto('/progress')

    await expect(page.getByRole('heading', { level: 1, name: WORDS.en.nav.progress, exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: /^web\d+, web\d+@orbit\.test$/ })).toBeVisible()
    await expect(page.locator('[data-state="failure"]')).toHaveCount(0)
  })
})
