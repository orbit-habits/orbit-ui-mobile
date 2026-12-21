import { expect, test } from './support'

test.describe('public account deletion page in English', () => {
  test.use({ person: 'signed-out', language: 'en' })

  test('names Profile, then Account, then Delete account', async ({ page }) => {
    await page.goto('/delete-account')
    await expect(page.getByText('Delete From Inside the App')).toBeVisible()
    await expect(page.getByText(/1\. Open Orbit and go to Profile\. 2\. Open Account and select "Delete account"\./)).toBeVisible()
    await expect(page.getByText(/Profile tab/)).toHaveCount(0)
  })
})

test.describe('public account deletion page in Brazilian Portuguese', () => {
  test.use({ person: 'signed-out', language: 'pt-BR' })

  test('names Perfil, then Conta, then Apagar a conta', async ({ page }) => {
    await page.goto('/delete-account')
    await expect(page.getByText('Apagar pelo aplicativo')).toBeVisible()
    await expect(page.getByText(/1\. Abra o Orbit e vá em Perfil\. 2\. Abra Conta e selecione "Apagar a conta"\./)).toBeVisible()
    await expect(page.getByText(/aba Perfil/)).toHaveCount(0)
  })
})

test('follows Profile, then Account, to reach Delete account in the app', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')

  await page.getByRole('navigation').getByRole('link', { name: 'Profile', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/profile')
  await expect(page.getByRole('button', { name: 'Delete account' })).toHaveCount(0)

  await page.locator('a[href="/profile/account"]').click()
  await expect(page).toHaveURL((url) => url.pathname === '/profile/account')
  await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeVisible()
})
