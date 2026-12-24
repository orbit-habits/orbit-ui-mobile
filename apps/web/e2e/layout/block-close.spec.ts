import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { makeChoiceLayoutBlock } from '@orbit/shared/test-support/choice-layout-fixtures'
import { makeConversationPage } from '@orbit/shared/test-support/conversation-fixtures'
import { questionBlockFixture } from '@orbit/shared/test-support/question-fixtures'
import { choiceBlockSchema } from '@orbit/shared/types/chat'
import { questionBlockSchema } from '@orbit/shared/types/question-block'
import { setLayoutFixtureSession } from './profile-session'
import { onLiveNode } from './on-live-node'
import { readTargetGeometry } from './press-shape-helpers'
import { test } from './upgrade-fixtures'

const CLOSED_AT = '2026-09-29T09:00:00Z'

function historyWith(kind: 'question' | 'choice', block: unknown) {
  const page = makeConversationPage()
  page.turns[0]!.image = null
  page.turns[1]!.responseJson = JSON.stringify({ aiMessage: '', actions: [], parts: [{ type: 'block', kind, block }] })
  page.turns[1]!.previewOutcomesJson = '[]'
  return page
}

function blocksFor(locale: 'en' | 'pt-BR') {
  const question = questionBlockSchema.parse(questionBlockFixture)
  const choice = choiceBlockSchema.parse(makeChoiceLayoutBlock(locale, false))
  return [
    { kind: 'question' as const, blockId: question.blockId, open: question, closed: { ...question, closedAtUtc: CLOSED_AT } },
    { kind: 'choice' as const, blockId: choice.blockId, open: choice, closed: { ...choice, closedAtUtc: CLOSED_AT } },
  ]
}

for (const width of [320, 412]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : pt
    for (const { kind, blockId, open, closed } of blocksFor(locale)) {
      test.describe(`Skip of the ${kind} question at ${width} in ${locale}`, () => {
        test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { aiMessagesUsed: 0 } })

        test('shows a 44 point skip word, closes the question and keeps it closed after a reload', async ({ page, context }) => {
          await setLayoutFixtureSession(context, [{
            path: API.chat.latestConversation,
            body: historyWith(kind, open),
            afterMutation: { method: 'POST', path: API.chat.closeBlock(blockId), body: historyWith(kind, closed) },
          }])
          await page.goto('/?astra=open')
          const conversation = page.locator('[data-shell-conversation="overlay"]')
          const card = conversation.locator('[data-ask-stage] .cv-ways')
          const close = card.getByRole('button', { name: messages.chat.question.skip, exact: true })
          await expect(close).toBeVisible()
          await page.evaluate(() => document.fonts.ready)

          const geometry = await onLiveNode(close, () => readTargetGeometry(close))
          expect(geometry.hit.width).toBeGreaterThanOrEqual(44)
          expect(geometry.hit.height).toBeGreaterThanOrEqual(44)
          test.info().annotations.push({ type: 'measured', description: `${geometry.hit.width} x ${geometry.hit.height} px` })
          const [frame, target] = [(await conversation.locator('[data-ask-stage]').boundingBox())!, (await close.boundingBox())!]
          expect(target.x).toBeGreaterThanOrEqual(frame.x)
          expect(target.x + target.width).toBeLessThanOrEqual(frame.x + frame.width)
          expect(await conversation.locator('[data-ask-stage]').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)

          const [closeResponse] = await Promise.all([
            page.waitForResponse(response => response.request().method() === 'POST' && response.request().headers()['next-action'] !== undefined && Boolean(response.request().postData()?.includes(blockId))),
            close.click(),
          ])
          expect(closeResponse.ok()).toBe(true)
          await expect(conversation.getByText(messages.chat.choice.closed, { exact: true })).toBeVisible()
          await expect(conversation.getByRole('button', { name: messages.chat.question.skip, exact: true })).toHaveCount(0)
          await expect(conversation.locator('[data-composer-input]')).toBeFocused()

          await page.goto('/?astra=open')
          await expect(conversation.getByText(messages.chat.choice.closed, { exact: true })).toBeVisible()
          await expect(conversation.getByRole('button', { name: messages.chat.question.skip, exact: true })).toHaveCount(0)
          await expect(conversation.locator('[data-ask-stage]')).toHaveCount(0)
        })
      })
    }
  }
}
