import { execFileSync } from 'node:child_process'
import { expect, test } from './support'

test.use({ language: 'pt-BR', viewport: { width: 360, height: 640 } })

test('a notice keeps its age when the browser loads across a minute', async ({ page, baseURL }) => {
  test.setTimeout(180_000)
  const { userId } = await (await page.request.get('/api/auth/session')).json() as { userId: string }
  expect(userId).toMatch(/^[\da-f-]{36}$/i)
  const slot = Number(new URL(baseURL!).port) - 3100
  expect(slot).toBeGreaterThanOrEqual(0)
  expect(slot).toBeLessThanOrEqual(9)
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- docker opens the local factory database
  execFileSync('docker', ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', `orbit_factory_${slot}`, '-v', 'ON_ERROR_STOP=1', '-c',
    `INSERT INTO "Notifications" ("Id", "UserId", "Title", "Body", "IsRead", "CreatedAtUtc", "UpdatedAtUtc", "IsDeleted") VALUES (gen_random_uuid(), '${userId}', 'Aviso de teste', 'Uma mensagem', false, now() - interval '12 minutes 5 seconds', now(), false)`])
  await page.addInitScript(() => {
    const OriginalDate = Date
    class BrowserDate extends OriginalDate {
      constructor(...args: [] | [number] | [string]) {
        super(...(args.length ? args : [OriginalDate.now() + 60_000]) as [number])
      }
      static now() { return OriginalDate.now() + 60_000 }
    }
    window.Date = BrowserDate as DateConstructor
  })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const importPrompt = page.getByRole('dialog', { name: 'Importar agenda?' })
  await page.addLocatorHandler(importPrompt, async () => {
    await importPrompt.getByRole('button', { name: 'Talvez depois' }).click()
  })
  await page.goto('/notifications')
  const notice = page.getByRole('button', { name: /^Aviso de teste\..*há 13 min/ })
  await expect(notice).toBeVisible({ timeout: 120_000 })
  await notice.click({ timeout: 15_000 })
  await expect(page.getByRole('dialog').getByText('Uma mensagem', { exact: true })).toBeVisible()
  expect(errors.filter(error => /hydration|server rendered/i.test(error))).toEqual([])
})
