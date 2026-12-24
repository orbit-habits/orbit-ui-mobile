import { execFileSync } from 'node:child_process'
import { test, expect } from './support'

test.use({ person: 'pro' })

const database = `orbit_factory_${process.env.ORBIT_SLOT ?? Number(new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100').port) - 3100}`
const setGuidedFlows = (enabled: boolean) => execFileSync(
  'docker',  // eslint-disable-line sonarjs/no-os-command-from-path -- the flag lives only in the docker database of this run, as in factory/app.mjs `psql`
  ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc',
    `UPDATE "AppFeatureFlags" SET "Enabled" = ${enabled} WHERE "Key" = 'orbit_guided_flows'`],
)

test.describe('with the guided flows flag off', () => {
  test.describe.configure({ mode: 'serial' })
  test.beforeAll(() => setGuidedFlows(false))
  test.afterAll(() => setGuidedFlows(true))

  // WHY: the line under the dial is for a screen reader on both apps (DESIGN.md "The proactive line", Today in the drawing), so it takes no visible room: the promise is that the habit on the dial stays where it is while the sentence arrives. https://github.com/thomasluizon/orbit-tickets/issues/3698
  test('the summary sentence arrives without moving the habit on the dial', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 700 })
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    expect((await page.request.post('/api/habits', { data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
    await page.goto('/')
    const habit = page.getByRole('list', { name: 'The habits of the day' }).getByRole('button', { name: 'Read ten pages', exact: true })
    await expect(habit).toBeVisible()
    const before = (await habit.boundingBox())!
    const sentence = page.locator('.today-quiet-sentence').first()
    await expect(sentence).toBeAttached()
    await expect(page.locator('[data-summary-skeleton]')).toHaveCount(0, { timeout: 60_000 })
    await expect(sentence).toHaveText(/\S/)
    const after = (await habit.boundingBox())!
    expect(after.y, 'the habit on the dial did not move when the sentence arrived').toBeCloseTo(before.y, 0)
    expect(after.x).toBeCloseTo(before.x, 0)
  })
})
