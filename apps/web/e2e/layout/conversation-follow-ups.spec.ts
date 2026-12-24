import { getShellConversationEntry } from './shell-conversation-entry'
import { settleAnimations } from './settle-animations'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { chatStreamEventSchema } from '@orbit/shared/types/chat'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'

const questions = [
  'Quer revisar os seus hábitos e planejar a rotina pra amanhã?',
  'Quer revisar os seus hábitos e planejar a rotina pra depois?',
]
const labels = ['Revisar amanhã', 'Revisar depois']
const profile = profileSchema.parse({ ...profileFixture, language: 'pt-BR', aiMessagesUsed: 0 })
const finalEvent = chatStreamEventSchema.parse({ type: 'final', response: {
  aiMessage: 'Podemos revisar a sua rotina.', actions: [], followUps: questions,
  followUpContext: questions.map((question, index) => ({ label: labels[index], question })),
} })

for (const width of [320, 412, 1352]) {
  for (const textScale of [1, 2]) {
    test.describe(`follow-up questions at ${width} with text scale ${textScale}`, () => {
      test.use({ appLocale: 'pt-BR', layoutProfile: profile, viewport: { width, height: 915 } })

      test('shows quiet contextual words after prose without a visible heading', async ({ page, context }) => {
        await context.route(`${LAYOUT_ORIGIN}${API.chat.stream}`, route => route.fulfill({
          contentType: 'text/event-stream', body: `data: ${JSON.stringify(finalEvent)}\n\n`,
        }))
        await page.goto('/')
        await getShellConversationEntry(page, width, pt).click()
        const conversation = page.locator('[data-shell-conversation="overlay"]')
        await conversation.locator('[data-composer-input]').fill('Como posso revisar a minha rotina?')
        await conversation.getByRole('button', { name: pt.shell.composer.send, exact: true }).click()
        const group = conversation.getByRole('group', { name: pt.chat.followUps.label, exact: true })
        await expect(group).toBeVisible()
        await expect(group.getByRole('button')).toHaveCount(2)
        await page.evaluate(() => document.fonts.ready)
        await page.addStyleTag({ content: `html { font-size: ${16 * textScale}px; }` })
        await page.evaluate(settleAnimations, undefined)

        const message = await conversation.locator('[data-bubble-role="ai"]').boundingBox()
        const prose = await conversation.locator('[data-bubble-role="ai"]').elementHandle()
        const firstChip = await group.getByRole('button').first().elementHandle()
        expect(message).not.toBeNull()
        expect(prose).not.toBeNull()
        expect(firstChip).not.toBeNull()
        await expect(group.getByText(pt.chat.followUps.label, { exact: true })).toHaveCount(0)
        const gap = await page.evaluate(({ proseElement, chipElement }) =>
          chipElement.getBoundingClientRect().top - proseElement.getBoundingClientRect().bottom,
        { proseElement: prose!, chipElement: firstChip! })
        expect(gap).toBeGreaterThanOrEqual(14)
        for (const [index, question] of questions.entries()) {
          expect(question).toHaveLength(60)
          const row = group.getByRole('button', { name: labels[index], exact: true })
          await expect(row).toHaveText(labels[index]!)
          await expect(row).not.toContainText(pt.nav.astra)
          await expect(row.locator('[data-asset="orbit-mascot"]')).toHaveCount(0)
          const geometry = await row.evaluate(element => {
            const text = element
            const bounds = element.getBoundingClientRect()
            return { left: bounds.left, width: bounds.width, height: bounds.height, groupWidth: element.closest('fieldset')!.getBoundingClientRect().width, title: element.getAttribute('title'),
              scrollWidth: text.scrollWidth, clientWidth: text.clientWidth,
              scrollHeight: text.scrollHeight, clientHeight: text.clientHeight,
              overflow: getComputedStyle(text).textOverflow, fontSize: parseFloat(getComputedStyle(text).fontSize) }
          })
          expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth)
          expect(geometry.scrollHeight).toBeLessThanOrEqual(geometry.clientHeight)
          expect(geometry.overflow).not.toBe('ellipsis')
          expect(geometry.title).toBeNull()
          if (index === 0) expect(Math.abs(geometry.left - message!.x)).toBeLessThanOrEqual(1)
          expect(geometry.width).toBeLessThanOrEqual(geometry.groupWidth)
          if (textScale === 1) expect(geometry.width).toBeLessThan(geometry.groupWidth)
          expect(geometry.fontSize).toBe(15)
          expect(geometry.height).toBeGreaterThanOrEqual(44)
        }
      })
    })
  }
}
