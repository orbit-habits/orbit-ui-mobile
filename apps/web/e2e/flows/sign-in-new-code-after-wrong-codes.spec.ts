import type { APIRequestContext, Page } from '@playwright/test'
import { WORDS, expect, test } from './support'
import { openSignIn } from '../support/sign-in-entry'

test.use({ person: 'signed-out' })

async function askForCode(page: Page, email: string, send: string) {
  await openSignIn(page)
  await page.locator('input[name="email"]').fill(email)
  await page.getByRole('button', { name: send, exact: true }).click()
}

async function typeCode(page: Page, label: string, code: string) {
  const answer = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/verify-code')
  await page.getByRole('textbox', { name: label }).fill(code)
  return answer
}

async function sendTenWrongCodesInOneHour(request: APIRequestContext, email: string) {
  let wrong = 0
  while (wrong < 10) {
    if (wrong > 0) await new Promise((resolve) => setTimeout(resolve, 61_000))
    const sent = await request.post('/api/auth/send-code', { data: { email, language: 'pt-BR' } })
    expect(sent.status(), `send-code after ${wrong} wrong codes`).toBe(200)
    for (let attempt = 0; attempt < 3 && wrong < 10; attempt++) {
      const verified = await request.post('/api/auth/verify-code', { data: { email, code: '000000', language: 'pt-BR' } })
      wrong += 1
      expect((await verified.json() as { errorCode?: string }).errorCode, `wrong code ${wrong}`)
        .toBe(wrong === 10 ? 'TOO_MANY_ATTEMPTS' : 'INVALID_VERIFICATION_CODE')
    }
  }
}

test.describe('in English', () => {
  test.use({ language: 'en' })

  test('three wrong codes ask for a new code, and the new code signs in within a minute', async ({ page }, { parallelIndex }) => {
    test.setTimeout(180_000)
    const words = WORDS.en
    await askForCode(page, `web${parallelIndex}@orbit.test`, words.auth.sendCode)

    for (const [index, wrong] of ['111111', '222222', '333333'].entries()) {
      const answer = await typeCode(page, words.auth.verificationCode, wrong)
      expect(answer.status(), `wrong code ${index + 1}`).toBe(401)
    }

    await expect(page.getByText('That code had 3 wrong tries, so ask me for another.', { exact: true })).toBeVisible()
    await expect(page.getByRole('textbox', { name: words.auth.verificationCode })).toBeDisabled()
    await expect(page.getByRole('button', { name: words.auth.verify, exact: true })).toHaveCount(0)
    await expect(page.getByText(words.auth.errors.tooManyAttempts)).toHaveCount(0)

    const resend = page.getByRole('button', { name: words.auth.resendCode, exact: true })
    await expect(resend).toBeVisible({ timeout: 65_000 })
    const sent = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/send-code')
    await resend.click()
    expect((await sent).status()).toBe(200)

    const answer = await typeCode(page, words.auth.verificationCode, '424242')
    expect(answer.status()).toBe(200)
    await page.waitForURL((url) => !url.pathname.startsWith('/login'))
  })
})

test.describe('in Brazilian Portuguese', () => {
  test.use({ language: 'pt-BR' })

  test('ten wrong codes in one hour stop the email code, and the time left shows after a reload', async ({ page }, { parallelIndex }) => {
    test.setTimeout(360_000)
    const words = WORDS['pt-BR']
    const email = `wrong-codes-${parallelIndex}-${Date.now()}@example.com`
    await sendTenWrongCodesInOneHour(page.request, email)

    const blocked = /^Muitos códigos errados\. (?:Entre com o Google(?: ou a Apple)?, ou espere|Espere) (\d+):(\d{2})\.$/
    for (const visit of ['first', 'after a reload']) {
      if (visit !== 'first') await page.reload()
      await askForCode(page, email, words.auth.sendCode)
      const line = page.getByText(blocked)
      await expect(line, visit).toBeVisible()
      const [, minutes] = blocked.exec((await line.textContent()) ?? '') ?? []
      expect(Number(minutes), visit).toBeGreaterThanOrEqual(50)
      expect(Number(minutes), visit).toBeLessThan(60)
      await expect(page.getByText(words.auth.codeSent)).toHaveCount(0)
      await expect(page.getByRole('button', { name: words.auth.verify, exact: true })).toHaveCount(0)
    }
  })
})
