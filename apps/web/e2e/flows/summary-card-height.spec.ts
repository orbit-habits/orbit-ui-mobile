import { execFileSync } from 'node:child_process'
import { test, expect } from './support'

test.use({ person: 'pro' })

const database = `orbit_factory_${Number(new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100').port) - 3100}`
const setGuidedFlows = (enabled: boolean) => execFileSync(
  'docker',  // eslint-disable-line sonarjs/no-os-command-from-path -- the flag lives only in the docker database of this run, as in factory/app.mjs `psql`
  ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc',
    `UPDATE "AppFeatureFlags" SET "Enabled" = ${enabled} WHERE "Key" = 'orbit_guided_flows'`],
)

test.describe('with the guided flows flag off', () => {
  test.describe.configure({ mode: 'serial' })
  test.beforeAll(() => setGuidedFlows(false))
  test.afterAll(() => setGuidedFlows(true))

  test('the summary card keeps the height of two lines for a short sentence', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 700 })
    await page.goto('/')
    const sentence = page.locator('.today-astra-sentence').first()
    await expect(sentence).toBeVisible()
    await expect(page.locator('[data-summary-skeleton]')).toHaveCount(0, { timeout: 60_000 })
    await expect(sentence).toHaveText(/\S/)
    const lineHeight = await sentence.evaluate((node) => Number.parseFloat(getComputedStyle(node).lineHeight))
    const box = await sentence.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(lineHeight * 2 - 1)
  })
})
