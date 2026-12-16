import { expect, type Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { smokeEnv } from './env'
import { openSignIn } from './sign-in-entry'
import { installTurnstileStub } from './turnstile'
import { installSmokeBypass } from './smoke-bypass'

export async function authenticate(page: Page): Promise<void> {
  await installSmokeBypass(page)
  await installTurnstileStub(page)
  await openSignIn(page)

  await page.locator('input[name="email"]').fill(smokeEnv.testEmail)
  await page.getByRole('button', { name: en.auth.sendCode, exact: true })
    .or(page.getByRole('button', { name: ptBR.auth.sendCode, exact: true }))
    .click()

  const code = page.locator('input[name="verificationCode"][autocomplete="one-time-code"]')
  await expect(code).toBeVisible()
  await code.fill(smokeEnv.testCode)

  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 })
}
