import { openShellConversation } from './shell-conversation-entry'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { chatBlockLayoutCases, makeChatBlockLayoutMessage } from '@orbit/shared/test-support/chat-block-layout'
import { chatStreamEventSchema } from '@orbit/shared/types/chat'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import { settleAnimations } from './settle-animations'

type Box = { left: number; right: number; top: number; bottom: number }
type Geometry = { turn: Box; previous: Box; prose: Box | null; blocks: (Box & { band: boolean })[] }

function expectSpacing(geometry: Geometry, withProse: boolean, width: number) {
  expect(geometry.turn.top - geometry.previous.bottom).toBeCloseTo(width >= 1024 ? 20 : 18, 1)
  if (withProse) expect(geometry.prose, 'the words show').not.toBeNull()
  const first = geometry.blocks[0]!
  if (withProse) {
    const [above, below] = geometry.prose!.top < first.top ? [geometry.prose!.bottom, first.top] : [geometry.blocks.at(-1)!.bottom, geometry.prose!.top]
    expect(below - above).toBeGreaterThanOrEqual(13.5)
  } else expect(first.top - geometry.turn.top).toBeLessThanOrEqual(24)
  for (const [index, block] of geometry.blocks.entries()) {
    if (block.band) expect(block.left).toBeLessThanOrEqual(geometry.turn.left + 0.5)
    else {
      expect(block.left).toBeCloseTo(geometry.turn.left, 1)
      expect(block.right).toBeCloseTo(geometry.turn.right, 1)
    }
    if (index === 0) continue
    const previous = geometry.blocks[index - 1]!
    const gap = block.top - previous.bottom
    if (block.band || previous.band) expect(gap).toBeGreaterThanOrEqual(13.5)
    else expect(gap).toBeCloseTo(14, 1)
  }
}

for (const width of [412, 600, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    for (const scenario of chatBlockLayoutCases) {
      const messages = locale === 'en' ? en : pt
      test.describe(`${scenario.kind} block spacing at ${width} in ${locale}`, () => {
        test.use({ appLocale: locale, viewport: { width, height: 915 },
          layoutProfile: profileSchema.parse({ ...profileFixture, plan: 'pro', hasProAccess: true, language: locale, aiMessagesUsed: 0 }) })

        test('keeps turns 18 apart (20 on a wide page), blocks 14 apart and in the thread column', async ({ page, context }) => {
          let prose = true
          await context.route(`${LAYOUT_ORIGIN}${API.chat.stream}`, route => {
            const message = makeChatBlockLayoutMessage(scenario, prose, `blocks-${prose}`)
            const event = chatStreamEventSchema.parse({ type: 'final', response: { ...scenario.fields,
              pendingOperations: message.pendingOperations, aiMessage: message.content, actions: message.actions ?? [] } })
            return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(event)}\n\n` })
          })
          await page.goto('/')
          await openShellConversation(page, width, messages)
          const conversation = page.locator('[data-shell-conversation="overlay"]')
          const articles = conversation.getByRole('feed').getByRole('article')
          for (const withProse of [true, false]) {
            prose = withProse
            await conversation.locator('[data-composer-input]').fill('Review the routine.')
            await conversation.getByRole('button', { name: messages.shell.composer.send, exact: true }).click()
            const turn = articles.last()
            await expect(turn.locator('[data-conversation-block]')).toHaveCount(scenario.count)
            await expect(conversation.getByRole('feed')).toHaveAttribute('aria-busy', 'false')
            await page.evaluate(() => document.fonts.ready)
            await turn.evaluate(settleAnimations)
            const geometry = await turn.evaluate(article => {
              const bounds = (element: Element) => {
                const rect = element.getBoundingClientRect()
                return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
              }
              const prose = article.querySelector('[data-bubble-role="ai"]')
              return { turn: bounds(article), previous: bounds(article.previousElementSibling!),
                prose: prose ? bounds(prose) : null,
                blocks: [...article.querySelectorAll('[data-conversation-block]')].map(block => ({ ...bounds(getComputedStyle(block).display === 'contents' ? block.firstElementChild! : block), band: block.matches('.k-band') || block.querySelector('.k-band') !== null })),
              }
            })
            expectSpacing(geometry, withProse, width)
          }
        })
      })
    }
  }
}
