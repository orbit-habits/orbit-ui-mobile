import { execFileSync } from 'node:child_process'
import { test, expect } from './support'

test.use({ person: 'pro', viewport: { width: 1352, height: 915 } })

const database = `orbit_factory_${Number(new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100').port) - 3100}`
const setGuidedFlows = (enabled: boolean) => execFileSync(
  'docker',  // eslint-disable-line sonarjs/no-os-command-from-path -- the flag lives only in the docker database of this run, as in factory/app.mjs `psql`
  ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc',
    `UPDATE "AppFeatureFlags" SET "Enabled" = ${enabled} WHERE "Key" = 'orbit_guided_flows'`],
)

// WHY: The layout spec of the classic import (row-geometry.spec.ts) failed once in CI while the import stayed on its progress bar. The real API has no Google account to import from, so this flow covers the real sheet that the import opens in. https://github.com/orbit-habits/orbit-ui-mobile/actions/runs/50845165069
test.describe('with the guided flows flag off', () => {
  test.describe.configure({ mode: 'serial' })
  test.beforeAll(() => setGuidedFlows(false))
  test.afterAll(() => setGuidedFlows(true))

  test('a Pro person opens the classic calendar import sheet and sees what to do next', async ({ page }) => {
    await page.goto('/calendar?import=1')
    const sheet = page.getByRole('dialog', { name: 'Calendars', exact: true })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByText('Connect Google Account', { exact: true })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
    await expect(sheet.getByRole('progressbar')).toHaveCount(0)
  })
})
