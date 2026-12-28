import { expect, test } from './support'

test.use({ person: 'free' })

const web = new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100')
const api = `http://localhost:${Number(web.port) + 2000}`

for (const lost of [1, 3]) {
  test(`a person whose last ${lost === 1 ? 'renewal answer' : `${lost} renewal answers`} got lost opens the Calendar and is still signed in`, async ({ page, playwright }, { parallelIndex }) => {
    const email = `web${parallelIndex}@orbit.test`
    await page.context().clearCookies()
    expect((await page.request.post('/api/auth/send-code', { data: { email, language: 'en' } })).ok()).toBe(true)
    expect((await page.request.post('/api/auth/verify-code', { data: { email, code: '424242', language: 'en' } })).ok()).toBe(true)

    const cookies = await page.context().cookies()
    const refreshToken = cookies.find((cookie) => cookie.name === 'refresh_token')?.value
    expect(refreshToken).toBeTruthy()
    await page.context().clearCookies({ name: 'auth_token' })

    const outside = await playwright.request.newContext()
    for (let attempt = 1; attempt <= lost; attempt++) {
      const renewal = await outside.post(`${api}/api/auth/refresh`, { data: { refreshToken } })
      expect(renewal.status(), `renewal ${attempt} that never reaches the browser`).toBe(200)
    }
    await outside.dispose()

    await page.goto('/calendar')
    await expect(page).toHaveURL(/\/calendar$/)
    await expect(page.getByRole('heading', { name: 'Calendar', exact: true }).first()).toBeVisible()
    await page.reload()
    await expect(page).toHaveURL(/\/calendar$/)
    await expect(page.getByRole('heading', { name: 'Calendar', exact: true }).first()).toBeVisible()
  })
}
