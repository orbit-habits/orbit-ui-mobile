import { execFileSync } from 'node:child_process'
import type { Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

test.setTimeout(180_000)

const slot = process.env.ORBIT_SLOT ?? String(Number(new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100').port) - 3100)
const psql = (statement: string) =>
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- docker is the only way into the database of the flow
  execFileSync('docker', ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', `orbit_factory_${Number(slot)}`, '-v', 'ON_ERROR_STOP=1', '-tAc', statement], { encoding: 'utf8' })
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`

const dayAt = (offset: number) => new Intl.DateTimeFormat('en-CA').format(new Date(Date.now() + offset * 86_400_000))
const LATE = ['Pay the internet bill', 'Answer the school', 'Buy pet food']

async function comeBackAfterFiveDays(page: Page, late: readonly string[]) {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const create = async (title: string, more: object) => {
    const made = await page.request.post('/api/habits', { data: { title, ...more } })
    expect(made.ok(), await made.text()).toBe(true)
    return ((await made.json()) as { id: string }).id
  }
  const last = await create('Buy a mat', { dueDate: dayAt(-5) })
  expect((await page.request.post(`/api/habits/${last}/log`, { data: { date: dayAt(-5) } })).ok()).toBe(true)
  for (const title of late) await create(title, { dueDate: dayAt(-3) })
  await create('Drink water', { frequencyUnit: 'Day', frequencyQuantity: 1 })
  await page.goto('/')
}

const plain = (title: string) => title.replace('|', ' ')

test.describe('a person on Pro who comes back to many late items', () => {
  test.use({ person: 'pro' })

  test('gets one press that makes the plan, and the plan changes the days only after the yes', async ({ page }) => {
    await comeBackAfterFiveDays(page, LATE)
    await expect(page.getByRole('heading', { level: 2, name: plain(en.today.return.offerTitle) })).toBeVisible()
    await expect(page.getByText(en.today.return.offerLine)).toBeVisible()
    await expect(page.getByRole('listitem').filter({ hasText: en.today.return.lateTasks })).toContainText('3')

    await page.getByRole('button', { name: en.today.return.reorganize, exact: true }).click()
    const conversation = page.locator('[data-shell-conversation="overlay"]')
    await expect(conversation.getByRole('article', { name: 'Orbit' }).getByRole('paragraph').filter({ hasText: 'Your late tasks move to tomorrow.' })).toBeVisible()
    for (const title of LATE) await expect(conversation.locator('.cv-change').filter({ hasText: title })).toBeVisible()
    await expect(conversation.locator('.cv-change').first()).toContainText(en.dates.tomorrow)
    const due = async () => {
      const { items } = (await (await page.request.get(`/api/habits?dateFrom=${dayAt(0)}&dateTo=${dayAt(1)}&includeOverdue=true`)).json()) as { items: { title: string; dueDate: string }[] }
      return items.filter((item) => LATE.includes(item.title)).map((item) => item.dueDate)
    }
    expect(await due()).toEqual(LATE.map(() => dayAt(-3)))

    await conversation.locator('[data-action-row] button').first().click()
    await expect(conversation.getByText(en.blockFrame.status.done).first()).toBeVisible()
    await expect.poll(due).toEqual(LATE.map(() => dayAt(1)))

    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Log habit: Drink water', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: en.today.return.reorganize, exact: true })).toHaveCount(0)
  })

  test('sees the day at one press, and the page does not come back on the next visit', async ({ page }) => {
    await comeBackAfterFiveDays(page, LATE)
    await page.getByRole('button', { name: en.today.return.seeDay, exact: true }).click()
    await expect(page.getByRole('button', { name: 'Log habit: Drink water', exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('button', { name: 'Log habit: Drink water', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: en.today.return.reorganize, exact: true })).toHaveCount(0)
  })

  test('sees the page with no offer when little stayed behind', async ({ page }) => {
    await comeBackAfterFiveDays(page, LATE.slice(0, 1))
    await expect(page.getByRole('heading', { level: 2, name: plain(en.today.return.title) })).toBeVisible()
    await expect(page.getByRole('button', { name: en.today.return.reorganize, exact: true })).toHaveCount(0)
  })
})

test.describe('a person on the free plan who comes back', () => {
  test.use({ person: 'free', language: 'pt-BR' })

  test('sees the page with no offer', async ({ page }) => {
    const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
    const savedTrial = psql(`SELECT COALESCE("TrialEndsAt"::text, '') FROM "Users" WHERE "Id" = ${quote(userId)};`).trim()
    psql(`UPDATE "Users" SET "TrialEndsAt" = NULL, "BonusProExpiresAtUtc" = NULL WHERE "Id" = ${quote(userId)};`)
    try {
      await comeBackAfterFiveDays(page, LATE)
      await expect(page.getByRole('heading', { level: 2, name: plain(ptBR.today.return.title) })).toBeVisible()
      await expect(page.getByRole('button', { name: ptBR.today.return.reorganize, exact: true })).toHaveCount(0)
    } finally {
      psql(`UPDATE "Users" SET "TrialEndsAt" = ${savedTrial ? `${quote(savedTrial)}::timestamptz` : 'NULL'} WHERE "Id" = ${quote(userId)};`)
    }
  })
})
