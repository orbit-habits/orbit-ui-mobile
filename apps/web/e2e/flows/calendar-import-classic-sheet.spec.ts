import { test, expect } from './support'

test.use({ person: 'pro', viewport: { width: 1352, height: 915 } })

test('a Pro person opens the calendar import and sees what to do next', async ({ page }) => {
  await page.goto('/calendar?import=1')
  await expect(page.getByRole('heading', { name: /Bring your\s*calendar here/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect Google Account', exact: true })).toBeVisible()
  await expect(page.getByRole('progressbar')).toHaveCount(0)
})
