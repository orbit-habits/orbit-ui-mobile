import { expect, test, WORDS } from './support'

// WHY: the full-screen failure names what failed in each language, never only "Something went wrong". https://github.com/orbit-habits/orbit-tickets/issues/3235
const SAYS = {
  'pt-BR': { title: 'O pedido não foi concluído', vague: /Algo deu errado/ },
  en: { title: 'The request did not finish', vague: /Something went wrong/ },
} as const

for (const language of ['pt-BR', 'en'] as const) {
  test.describe(`${language}: a page that breaks names what failed`, () => {
    test.use({ language })
    const words = WORDS[language]
    const says = SAYS[language]

    test('the failure screen says the request did not finish', async ({ page }) => {
      test.setTimeout(180_000)
      await page.setViewportSize({ width: 360, height: 640 })
      // WHY: a profile answer without its fields makes the page shell throw while it renders, so the app error boundary shows the full-screen failure. https://nextjs.org/docs/app/api-reference/file-conventions/error
      await page.route((url) => url.pathname === '/api/profile', (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({ status: 200, contentType: 'application/json', body: '[1]' })
          : route.continue())
      await page.goto('/progress')

      const failure = page.locator('[data-state="failure"]')
      await expect(failure.getByRole('heading', { name: says.title })).toBeVisible({ timeout: 60_000 })
      await expect(failure.getByRole('heading')).toHaveText(new RegExp(says.title.replace(/ (?=\S+$)/, '\\s*')))
      await expect(failure).not.toContainText(says.vague)
      await expect(failure).toContainText(words.errorScreen.body)

      await expect(failure.getByRole('button', { name: words.errorScreen.retry, exact: true })).toBeVisible()
    })
  })
}
