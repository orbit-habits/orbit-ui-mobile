import { expect, test, WORDS } from './support'

const web = new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100')
const api = `http://localhost:${Number(web.port) + 2000}`

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(`sign in after session expiry (${language})`, () => {
    test.use({ language })
    test('a new habit that the expired session refused shows the reason and keeps every answer after the sign-in', async ({ page, playwright }, { parallelIndex }) => {
      test.setTimeout(180_000)
      const words = WORDS[language]
      await page.setViewportSize({ width: 390, height: 844 })
      const email = `web${parallelIndex}@orbit.test`
      await page.context().clearCookies()
      expect((await page.request.post('/api/auth/send-code', { data: { email, language } })).ok()).toBe(true)
      expect((await page.request.post('/api/auth/verify-code', { data: { email, code: '424242', language } })).ok()).toBe(true)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)

      await page.goto('/habits/new')
      const titleInput = page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true })
      await titleInput.fill('Morning walk')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await page.getByRole('radio', { name: new RegExp(`^${words.habits.flow.when.everyDay}`) }).click()
      await page.getByRole('radio', { name: new RegExp(`^${words.habits.flow.time.none}`) }).click()
      const create = page.getByRole('button', { name: words.habits.createHabit, exact: true })
      await expect(create).toBeVisible()

      const refreshToken = (await page.context().cookies()).find((cookie) => cookie.name === 'refresh_token')?.value
      expect(refreshToken).toBeTruthy()
      const apiSide = await playwright.request.newContext()
      expect((await apiSide.post(`${api}/api/auth/logout`, { data: { refreshToken } })).ok()).toBe(true)
      await apiSide.dispose()
      await page.context().clearCookies({ name: 'auth_token' })

      await create.click()
      const notice = page.getByRole('alert').filter({ hasText: words.auth.sessionSignedOut })
      await expect(notice).toBeVisible()
      await notice.getByRole('button', { name: words.auth.signIn, exact: true }).click()
      await expect(page).toHaveURL(/\/login/)
      await expect(page.getByText(words.auth.sessionSignedOut)).toBeVisible()
      await page.getByRole('textbox', { name: words.auth.email, exact: true }).fill(email)
      await page.getByRole('button', { name: words.auth.sendCode, exact: true }).click()
      await expect(page.getByRole('textbox', { name: words.auth.verificationCode }).first()).toBeVisible()
      await page.getByRole('textbox', { name: words.auth.verificationCode }).first().fill('424242')
      await expect(page).toHaveURL(/\/habits\/new/)
      await expect(titleInput).toHaveValue('Morning walk')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(create).toBeVisible()
      await create.click()
      await expect(page.getByRole('button', { name: words.result.createAnother, exact: true })).toBeVisible()
    })
  })
}
