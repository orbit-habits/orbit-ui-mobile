import { expect, type BrowserContext, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { choiceBlockFixture } from '@orbit/shared/test-support/choice-fixtures'
import { makeConversationPage } from '@orbit/shared/test-support/conversation-fixtures'
import { questionBlockFixture } from '@orbit/shared/test-support/question-fixtures'
import { chatStreamEventSchema } from '@orbit/shared/types/chat'
import { questionBlockSchema } from '@orbit/shared/types/question-block'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const cards = [
  { kind: 'question', block: questionBlockSchema.parse({ ...questionBlockFixture, questions: questionBlockFixture.questions.slice(0, 1) }) },
  { kind: 'choice', block: choiceBlockFixture },
]
const finalEvent = chatStreamEventSchema.parse({ type: 'final', response: { aiMessage: 'Noted.', actions: [] } })

async function sendCardWithHeldReply(page: Page, context: BrowserContext, { kind, block }: (typeof cards)[number]) {
  const history = makeConversationPage()
  history.turns[0]!.image = null
  history.turns[1]!.responseJson = JSON.stringify({ aiMessage: '', actions: [], parts: [{ type: 'block', kind, block }] })
  history.turns[1]!.previewOutcomesJson = '[]'
  await setLayoutFixtureSession(context, [{ path: API.chat.latestConversation, body: history }])
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await context.route(`${LAYOUT_ORIGIN}${API.chat.stream}`, async route => {
    await held
    await route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(finalEvent)}\n\n` })
  })
  await page.goto('/?astra=open')
  const conversation = page.locator('[data-shell-conversation="overlay"]')
  const card = conversation.locator(`[data-answer-block="${kind}"]`)
  const send = card.getByRole('button', { name: en.chat.choice.submit, exact: true })
  await (kind === 'question' ? card.locator('[data-option-card]') : card.getByRole('radio')).first().click()
  await Promise.all([page.waitForRequest(`${LAYOUT_ORIGIN}${API.chat.stream}`), send.click()])
  return { composer: conversation.locator('[data-composer-input]'), closedLine: card.locator('p[tabindex="-1"]'), release }
}

test.use({ appLocale: 'en', layoutProfile: { aiMessagesUsed: 0 }, guidedFlows: true })

for (const card of cards) {
  test.describe(`focus after the ${card.kind} card reply ends`, () => {
    test('stays in the composer that the person typed in while the reply streamed', async ({ page, context }) => {
      const { composer, closedLine, release } = await sendCardWithHeldReply(page, context, card)
      await composer.click()
      await page.keyboard.type('Plan tomorrow')
      await expect(closedLine).toHaveCount(0)
      release()
      await expect(closedLine).toBeVisible()
      await page.keyboard.type(' too')
      await expect(composer).toBeFocused()
      await expect(composer).toHaveValue('Plan tomorrow too')
    })

    test('moves to the closed line when the person did not move', async ({ page, context }) => {
      const { closedLine, release } = await sendCardWithHeldReply(page, context, card)
      release()
      await expect(closedLine).toBeFocused()
    })
  })
}
