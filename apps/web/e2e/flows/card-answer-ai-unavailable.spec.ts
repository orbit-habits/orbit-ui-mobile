import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

const database = `orbit_factory_${Number(process.env.ORBIT_SLOT ?? 0)}`
const psql = (statement: string) =>
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- docker is the only way into the database of the flow
  execFileSync('docker', ['exec', 'orbit-factory-postgres', 'psql', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-tAc', statement], { encoding: 'utf8' })
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`

function storeAskedMultipleChoiceCard(userId: string, blockId: string) {
  const options = [{ Id: 'morning', Label: 'Morning' }, { Id: 'evening', Label: 'Evening' }]
  const definition = { Form: 'choice', Title: 'Plan my week: when do you want to walk?', Options: options, Items: [], MultiSelect: true, AllowFreeText: true }
  const card = { blockId, question: definition.Title, options: options.map(({ Id, Label }) => ({ id: Id, label: Label })), multiSelect: true, allowFreeText: true, expiresAtUtc: '2099-01-01T00:00:00Z' }
  const response = { aiMessage: '', actions: [], parts: [{ type: 'block', kind: 'choice', block: card }] }
  const conversationId = randomUUID()
  const turn = (role: string, order: number, content: string, responseJson: string | null) =>
    `(${quote(randomUUID())}, ${quote(userId)}, ${quote(randomUUID())}, ${quote(role)}, now() - interval '1 minute', ${quote(content)}, '[]', ${responseJson ? quote(responseJson) : 'NULL'}, ${quote(conversationId)}, ${order})`
  psql(`INSERT INTO "IssuedAstraBlocks" ("Id", "UserId", "Form", "DefinitionJson", "CreatedAtUtc", "ExpiresAtUtc") VALUES (${quote(blockId)}, ${quote(userId)}, 'choice', ${quote(JSON.stringify(definition))}::jsonb, now(), now() + interval '1 day');
    INSERT INTO "ConversationTurns" ("Id", "UserId", "TurnId", "Role", "CreatedAtUtc", "Content", "ToolCallsJson", "ResponseJson", "ConversationId", "TurnOrder")
    VALUES ${turn('user', 1, 'Help me plan a walk', null)}, ${turn('assistant', 2, '', JSON.stringify(response))}`)
}

test('a card answer that fails because the AI is unavailable does not say the selection is wrong', async ({ page }) => {
  const { userId } = (await (await page.request.get('/api/auth/session')).json()) as { userId: string }
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const blockId = randomUUID()
  storeAskedMultipleChoiceCard(userId, blockId)

  await page.goto('/?astra=open')
  const card = page.locator('section[data-conversation-block]')
  await card.getByText('Morning', { exact: true }).click()
  const answered = page.waitForResponse(response => response.request().method() === 'POST' && Boolean(response.request().postData()?.includes(blockId)))
  await card.getByRole('button', { name: en.chat.choice.submit, exact: true }).click()
  expect((await answered).status()).toBe(200)

  const conversation = page.locator('[data-shell-conversation="overlay"]')
  await expect(conversation.getByText(en.chat.choice.invalid, { exact: true })).toHaveCount(0)
  await expect(conversation.getByText(en.chat.choice.error, { exact: true }).first()).toBeVisible()
})
