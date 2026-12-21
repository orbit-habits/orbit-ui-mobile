import { execFileSync } from 'node:child_process'
import { expect, test } from './support'

test.use({ language: 'pt-BR', viewport: { width: 360, height: 640 } })

const database = () => `orbit_factory_${Number(new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100').port) - 3100}`
const sql = (statement: string) => execFileSync('docker', ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database(), '-v', 'ON_ERROR_STOP=1', '-tAc', statement]) // eslint-disable-line sonarjs/no-os-command-from-path -- the factory and CI start Postgres as the container orbit-factory-postgres

test('the proactive sentence of the morning shows whole in the two lines of the Hoje line at 360 px', async ({ page }) => {
  const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
  const timeZone = 'UTC'
  expect((await page.request.put('/api/profile/timezone', { data: { timeZone } })).ok()).toBe(true)
  const today = new Date().toLocaleDateString('en-CA', { timeZone })
  for (const title of ['Água - 2L', 'Ler dez páginas']) {
    const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today } })
    expect(created.ok()).toBe(true)
  }
  sql(`DELETE FROM "ProactiveItems" WHERE "UserId" = '${userId}'`)
  sql(`INSERT INTO "ProactiveItems" ("Id","UserId","Trigger","LocalDate","FactsJson","Text","ActionLabel","ActionPrompt","CreatedAtUtc") VALUES (gen_random_uuid(),'${userId}',6,'${today}','{"trigger":"MorningPlan"}','x','Ver meu dia','Mostre meus hábitos.',now())`)

  await page.goto('/')

  const sentence = page.locator('.today-astra-sentence > span').first()
  await expect(sentence).toContainText('e mais 1')
  const text = (await sentence.textContent()) ?? ''
  expect(text.length).toBeLessThanOrEqual(57)
  const clipped = await sentence.evaluate((element) => element.scrollHeight > element.clientHeight + 1)
  expect(clipped, text).toBe(false)
})
