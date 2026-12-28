import { execFileSync } from 'node:child_process'
import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

const offsetToNineLocal = (((9 - new Date().getUTCHours() + 12) % 24) + 24) % 24 - 12
const timeZone = offsetToNineLocal === 0 ? 'Etc/GMT' : `Etc/GMT${offsetToNineLocal > 0 ? '-' : '+'}${Math.abs(offsetToNineLocal)}`

test.use({ person: 'pro', viewport: { width: 360, height: 640 }, timezoneId: timeZone })

const database = `orbit_factory_${process.env.ORBIT_SLOT ?? Number(new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100').port) - 3100}`
const sql = (statement: string) => execFileSync(
  'docker',  // eslint-disable-line sonarjs/no-os-command-from-path -- the proactive item lives only in the docker database of this run, as in factory/app.mjs `psql`
  ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc', statement],
)

test('the Get started card does not move the habit row after Today shows it', async ({ page, today }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/profile/timezone', { data: { timeZone } })).ok()).toBe(true)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)

  await page.addInitScript(() => {
    const tops: number[] = []
    ;(window as unknown as { rowTops: number[] }).rowTops = tops
    const record = () => {
      const row = document.querySelector('.k-check[data-front]')
      if (row) tops.push(Math.round(row.getBoundingClientRect().top * 100) / 100)
      requestAnimationFrame(record)
    }
    requestAnimationFrame(record)
  })
  await page.goto('/')

  const row = today.log('Read ten pages')
  await expect(row).toBeVisible()
  const dial = page.getByRole('list', { name: en.today.dial.label, exact: true })
  const steps = page.getByRole('list', { name: en.habits.sectionLabel, exact: true }).getByRole('button')
  await expect(dial).toBeVisible()
  await expect(steps).toHaveCount(4)
  await expect(page.locator('[data-summary-skeleton]')).toHaveCount(0, { timeout: 60_000 })
  await expect(page.locator('.today-quiet-sentence').first()).toHaveText(/\S/)
  await page.waitForTimeout(500)

  const tops = await page.evaluate(() => (window as unknown as { rowTops: number[] }).rowTops)
  expect(new Set(tops.slice(tops.findIndex((top) => top > 0))).size, `row tops over time: ${[...new Set(tops)].join(", ")}`).toBe(1)
  const rowBox = (await row.boundingBox())!
  expect(rowBox.y + rowBox.height, 'the row is inside the first screen').toBeLessThanOrEqual(640)
  const stepMoon = dial.getByRole('button', { name: en.today.setupChecklist.items.logHabit, exact: true })
  await expect(stepMoon).toBeVisible()
  expect(await row.evaluate((front, moon) => Boolean(front.compareDocumentPosition(moon!) & Node.DOCUMENT_POSITION_FOLLOWING), await stepMoon.elementHandle()), 'the steps follow the habit in the dial').toBe(true)

  await test.step('a proactive sentence of the morning shows whole in the two lines of the Hoje line', async () => {
    const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
    expect((await page.request.put('/api/profile/language', { data: { language: 'pt-BR' } })).ok()).toBe(true)
    expect((await page.request.post('/api/habits', { data: { title: 'Drink water', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
    const today = new Date().toLocaleDateString('en-CA', { timeZone })
    const written = 'Hoje, lembre-se de se hidratar, ler com calma e enviar os documentos.'
    sql(`DELETE FROM "ProactiveItems" WHERE "UserId" = '${userId}'`)
    sql(`INSERT INTO "ProactiveItems" ("Id","UserId","Trigger","LocalDate","FactsJson","Text","ActionLabel","ActionPrompt","CreatedAtUtc") VALUES (gen_random_uuid(),'${userId}',6,'${today}','{"NamedHabits":["Drink water","Read ten pages"]}','${written}','Ver meu dia','Mostre meus hábitos.',now())`)

    await page.goto('/', { waitUntil: 'domcontentloaded' })

    const sentence = page.locator('.today-quiet-sentence').first()
    await expect(sentence).toHaveText(written)
    expect(await sentence.evaluate((element) => element.scrollHeight > element.clientHeight + 1)).toBe(false)
  })

  await test.step('the daily summary sentence on Hoje shows the habit name whole in Portuguese at 360 wide', async () => {
    const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
    sql(`DELETE FROM "ProactiveItems" WHERE "UserId" = '${userId}'`)
    sql(`DELETE FROM "Habits" WHERE "UserId" = '${userId}'`)
    for (const title of ['Beber 2 litros de água', 'Ler 10 páginas']) {
      expect((await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
    }

    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('[data-summary-skeleton]')).toHaveCount(0, { timeout: 60_000 })
    const sentence = page.locator('.today-quiet-sentence').first()
    await expect(sentence).toContainText('Beber 2 litros de água')
    expect(await sentence.evaluate((element) => element.scrollHeight > element.clientHeight + 1)).toBe(false)
  })
})
