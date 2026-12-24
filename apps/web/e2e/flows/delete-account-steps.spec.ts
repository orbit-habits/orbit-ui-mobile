import { expect, test } from './support'

test.describe('public account deletion steps in English', () => {
  test.use({ person: 'signed-out', language: 'en' })

  test('names Profile, then Account, then Delete account on /delete-account', async ({ page }) => {
    await page.goto('/delete-account')
    await expect(page.getByText('Delete from inside the app')).toBeVisible()
    await expect(page.getByRole('listitem').filter({ hasText: /^\d\. / })).toHaveText([/^1\. Open Orbit and go to Profile\.$/, /^2\. Open Account and select "Delete account"\.$/, /^3\. /, /^4\. /])
    await expect(page.getByText(/Profile tab/)).toHaveCount(0)
  })

  test('names Profile, then Account, then Delete account in /privacy Data Deletion', async ({ page }) => {
    await page.goto('/privacy')
    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Data Deletion', exact: true }) })
    await section.scrollIntoViewIfNeeded()
    await expect(section.getByRole('heading', { name: 'Data Deletion', exact: true })).toBeVisible()
    await expect(section.getByText('1. Go to Profile, open Account, and select "Delete account"', { exact: true })).toBeVisible()
    await expect(section.getByText('1. Go to Profile and select "Delete account"')).toHaveCount(0)
  })
})

test.describe('public account deletion steps in Brazilian Portuguese', () => {
  test.use({ person: 'signed-out', language: 'pt-BR' })

  test('names Perfil, then Conta, then Apagar a conta on /delete-account', async ({ page }) => {
    await page.goto('/delete-account')
    await expect(page.getByText('Apagar pelo aplicativo')).toBeVisible()
    await expect(page.getByRole('listitem').filter({ hasText: /^\d\. / })).toHaveText([/^1\. Abra o Orbit e vá em Perfil\.$/, /^2\. Abra Conta e selecione "Apagar a conta"\.$/, /^3\. /, /^4\. /])
    await expect(page.getByText(/aba Perfil/)).toHaveCount(0)
  })

  test('names Perfil, then Conta, then Apagar a conta in /privacy Data Deletion', async ({ page }) => {
    await page.goto('/privacy')
    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Apagar os seus dados', exact: true }) })
    await section.scrollIntoViewIfNeeded()
    await expect(section.getByRole('heading', { name: 'Apagar os seus dados', exact: true })).toBeVisible()
    await expect(section.getByText('1. Vá em Perfil, abra Conta e selecione "Apagar a conta"', { exact: true })).toBeVisible()
    await expect(section.getByText('1. Vá ao Perfil e selecione "Apagar a conta"')).toHaveCount(0)
  })
})

test('follows Profile, then Account, to reach Delete account in the app', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')

  await page.getByRole('navigation').getByRole('link', { name: 'Profile', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/profile')
  await expect(page.getByRole('button', { name: 'Delete account' })).toHaveCount(0)

  await page.getByRole('navigation', { name: 'Profile', exact: true }).getByRole('link', { name: 'Account', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/profile/account')
  await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeVisible()
})
