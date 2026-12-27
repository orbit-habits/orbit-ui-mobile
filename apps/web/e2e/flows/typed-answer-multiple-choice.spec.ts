import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { EARLIER_USER_COLUMNS } from '@orbit/shared/chat'
import en from '@orbit/shared/i18n/en.json'
import { expect, openConversation, test } from './support'

const database = `orbit_factory_${Number(process.env.ORBIT_SLOT ?? 0)}`
const psql = (statement: string) =>
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- docker is the only way into the database of the flow
  execFileSync('docker', ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc', statement], { encoding: 'utf8' })
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`

const reopenChecklistBeforeFirstAiTurn = (userId: string) =>
  psql(`UPDATE "Users" SET "HasTriedAi" = false, "${EARLIER_USER_COLUMNS.hasTriedAi}" = false, "HasCompletedOnboardingChecklist" = false WHERE "Id" = ${quote(userId)}`)
const storedTriedAi = (userId: string) => psql(`SELECT "HasTriedAi" FROM "Users" WHERE "Id" = ${quote(userId)}`).trim()
const storedPreviousTriedAi = (userId: string) => psql(`SELECT "${EARLIER_USER_COLUMNS.hasTriedAi}" FROM "Users" WHERE "Id" = ${quote(userId)}`).trim()

function storeAskedMultipleChoiceCard(userId: string, blockId: string) {
  const options = [{ Id: 'morning', Label: 'Morning' }, { Id: 'evening', Label: 'Evening' }]
  const definition = { Form: 'choice', Title: 'When do you want to walk?', Options: options, Items: [], MultiSelect: true, AllowFreeText: true }
  const card = { blockId, question: definition.Title, options: options.map(({ Id, Label }) => ({ id: Id, label: Label })), multiSelect: true, allowFreeText: true, expiresAtUtc: '2099-01-01T00:00:00Z' }
  const response = { aiMessage: '', actions: [], parts: [{ type: 'block', kind: 'choice', block: card }] }
  const conversationId = randomUUID()
  const turn = (role: string, order: number, content: string, responseJson: string | null) =>
    `(${quote(randomUUID())}, ${quote(userId)}, ${quote(randomUUID())}, ${quote(role)}, now() - interval '1 minute', ${quote(content)}, '[]', ${responseJson ? quote(responseJson) : 'NULL'}, ${quote(conversationId)}, ${order})`
  psql(`INSERT INTO "IssuedAiBlocks" ("Id", "UserId", "Form", "DefinitionJson", "CreatedAtUtc", "ExpiresAtUtc") VALUES (${quote(blockId)}, ${quote(userId)}, 'choice', ${quote(JSON.stringify(definition))}::jsonb, now(), now() + interval '1 day');
    INSERT INTO "ConversationTurns" ("Id", "UserId", "TurnId", "Role", "CreatedAtUtc", "Content", "ToolCallsJson", "ResponseJson", "ConversationId", "TurnOrder")
    VALUES ${turn('user', 1, 'Help me plan a walk', null)}, ${turn('assistant', 2, '', JSON.stringify(response))}`)
}

test('a person sends a typed answer on a multiple choice card without checking a box', async ({ page }) => {
  test.setTimeout(180_000)
  const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const blockId = randomUUID()
  reopenChecklistBeforeFirstAiTurn(userId)
  storeAskedMultipleChoiceCard(userId, blockId)

  await page.goto('/')
  const card = await openConversation(page)
  const send = card.getByRole('button', { name: en.chat.choice.submit, exact: true })
  await expect(send).toBeVisible()
  await expect(send).toBeDisabled()

  await card.getByRole('button', { name: en.chat.choice.freeText, exact: true }).click()
  await card.getByLabel(en.chat.choice.freeText).fill('After lunch, around two')
  await expect(send).toBeEnabled()

  const answered = page.waitForResponse(response => response.request().method() === 'POST' && Boolean(response.request().postData()?.includes(blockId)))
  await send.click()
  const response = await answered
  expect(response.request().postData()).toContain('After lunch, around two')
  expect(response.status()).toBe(200)
  const conversation = card
  await expect(conversation.getByText('After lunch, around two', { exact: true })).toBeVisible()
  await expect(conversation.getByText(en.chat.choice.error, { exact: true })).toHaveCount(0)

  await test.step('the closed line takes the focus when the person did not move', async () => {
    await expect(conversation.locator('[data-answer-block] p[tabindex="-1"]')).toBeFocused()
  })

  await test.step('the API stores that the person tried the AI under the new name only', async () => {
    await expect.poll(() => storedTriedAi(userId), { timeout: 90_000 }).toBe('t')
    expect(storedPreviousTriedAi(userId)).toBe('f')
  })
})
