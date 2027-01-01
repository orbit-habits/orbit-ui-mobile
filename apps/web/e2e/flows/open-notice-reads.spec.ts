import { execFileSync } from 'node:child_process'
import { expect, test } from './support'

test.use({ viewport: { width: 390, height: 844 } })

test('opening a notice marks only that notice read', async ({ page, baseURL }) => {
  test.setTimeout(180_000)
  const { userId } = await (await page.request.get('/api/auth/session')).json() as { userId: string }
  expect(userId).toMatch(/^[\da-f-]{36}$/i)
  const slot = Number(new URL(baseURL!).port) - 3100
  expect(slot).toBeGreaterThanOrEqual(0)
  expect(slot).toBeLessThanOrEqual(9)
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- docker opens the local factory database
  execFileSync('docker', ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', `orbit_factory_${slot}`, '-v', 'ON_ERROR_STOP=1', '-c',
    `INSERT INTO "Notifications" ("Id", "UserId", "Title", "Body", "IsRead", "CreatedAtUtc", "UpdatedAtUtc", "IsDeleted") VALUES (gen_random_uuid(), '${userId}', 'First notice', 'First message', false, now(), now(), false), (gen_random_uuid(), '${userId}', 'Second notice', 'Second message', false, now(), now(), false)`])
  await page.addLocatorHandler(page.getByRole('button', { name: 'Maybe later', exact: true }), async (button) => { await button.click() })
  await page.goto('/notifications')
  await expect(page.getByText('2 new', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^First notice\./ }).click()
  await expect(page.getByRole('button', { name: 'Mark read', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByText('1 new', { exact: true })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'First notice' })).toHaveAttribute('data-read', 'true')
  await expect(page.getByRole('listitem').filter({ hasText: 'Second notice' })).toHaveAttribute('data-read', 'false')
})
