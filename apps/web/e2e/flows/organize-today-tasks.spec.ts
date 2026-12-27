import { execFileSync } from 'node:child_process'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

const slot = process.env.ORBIT_SLOT ?? String(Number(new URL(process.env.FLOW_BASE_URL ?? 'http://localhost:3100').port) - 3100)
const database = `orbit_factory_${Number(slot)}`
const psql = (statement: string) =>
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- docker is the only way into the database of the flow
  execFileSync('docker', ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc', statement], { encoding: 'utf8' })
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`

function todayDateString() {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

test.describe('free plan', () => {
  test.use({ person: 'free', language: 'en' })

  test('shows Organize tasks with Pro only on Today when 5 loose open tasks exist, and opens Pro without spending a message', async ({ page }) => {
    const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
    const savedTrial = psql(`SELECT COALESCE("TrialEndsAt"::text, '') FROM "Users" WHERE "Id" = ${quote(userId)};`).trim()
    psql(`UPDATE "Users" SET "TrialEndsAt" = NULL, "BonusProExpiresAtUtc" = NULL WHERE "Id" = ${quote(userId)};`)
    try {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const dueDate = todayDateString()

      expect((await page.request.post('/api/habits', { data: { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate } })).ok()).toBe(true)
      const doneTask = await page.request.post('/api/habits', { data: { title: 'Finished errand', dueDate } })
      expect(doneTask.ok()).toBe(true)
      expect((await page.request.post(`/api/habits/${((await doneTask.json()) as { id: string }).id}/log`, { data: {} })).ok()).toBe(true)

      for (const title of ['Pay electricity bill', 'Transfer rent money', 'Check bank statement', 'Buy paint for house']) {
        expect((await page.request.post('/api/habits', { data: { title, dueDate } })).ok()).toBe(true)
      }

      await page.goto('/')
      await expect(page.getByText('Walk').first()).toBeVisible()
      await expect(page.getByRole('button', { name: /^Organize tasks/ })).toHaveCount(0)

      expect((await page.request.post('/api/habits', { data: { title: 'Measure bedroom wall', dueDate } })).ok()).toBe(true)
      await page.reload()

      const organize = page.getByRole('button', { name: `Organize tasks, ${en.common.proBadge}`, exact: true })
      await expect(organize).toBeVisible()

      await page.getByRole('radio', { name: en.habits.viewAll, exact: true }).click()
      await expect(organize).toHaveCount(0)

      await page.getByRole('radio', { name: en.habits.viewGeneral, exact: true }).click()
      await expect(organize).toHaveCount(0)

      await page.getByRole('radio', { name: en.habits.viewToday, exact: true }).click()
      await expect(organize).toBeVisible()

      await page.getByRole('button', { name: en.dates.previousDay, exact: true }).click()
      await expect(organize).toHaveCount(0)

      await page.getByRole('button', { name: en.dates.nextDay, exact: true }).click()
      await expect(organize).toBeVisible()

      const beforeProfile = (await (await page.request.get('/api/profile')).json()) as { aiMessagesUsed: number }
      await organize.click()
      await expect(page).toHaveURL(/\/upgrade/)
      await expect(page.locator('[data-shell-conversation="overlay"]')).toHaveCount(0)

      const profile = (await (await page.request.get('/api/profile')).json()) as { aiMessagesUsed: number }
      expect(profile.aiMessagesUsed - beforeProfile.aiMessagesUsed).toBe(0)
    } finally {
      psql(`UPDATE "Users" SET "TrialEndsAt" = ${savedTrial ? `${quote(savedTrial)}::timestamptz` : 'NULL'} WHERE "Id" = ${quote(userId)};`)
    }
  })
})

test.describe('pro plan in Portuguese', () => {
  test.use({ person: 'pro', language: 'pt-BR' })

  test('opens the conversation, proposes groups on one approval card, and shows the groups on Hoje after approval', async ({ page }) => {
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    const dueDate = todayDateString()

    for (const title of [
      'Pagar conta de luz',
      'Transferir aluguel',
      'Conferir extrato do banco',
      'Comprar tinta da sala',
      'Medir parede do quarto',
      'Chamar encanador',
    ]) {
      expect((await page.request.post('/api/habits', { data: { title, dueDate } })).ok()).toBe(true)
    }

    const beforeProfile = (await (await page.request.get('/api/profile')).json()) as { aiMessagesUsed: number }
    await page.goto('/')
    const organize = page.getByRole('button', { name: 'Organizar tarefas', exact: true })
    await expect(organize).toBeVisible()

    await organize.click()

    const conversation = page.locator('[data-shell-conversation="overlay"]')
    await expect(conversation).toBeVisible()
    await expect(conversation.getByText('Contas e banco')).toBeVisible()
    await expect(conversation.getByText('Pagar conta de luz')).toBeVisible()
    await expect(conversation.getByText('Casa')).toBeVisible()

    await conversation.getByRole('button', { name: /^Criar/ }).click()
    await expect(conversation.getByText(ptBR.blockFrame.status.done).first()).toBeVisible()

    await conversation.getByRole('button', { name: ptBR.common.closeConversation, exact: true }).click()
    await expect(conversation).toBeHidden()

    await expect(page.getByText('Contas e banco').first()).toBeVisible()
    await expect(organize).toHaveCount(0)

    const profile = (await (await page.request.get('/api/profile')).json()) as { aiMessagesUsed: number }
    expect(profile.aiMessagesUsed - beforeProfile.aiMessagesUsed).toBe(1)
  })
})
