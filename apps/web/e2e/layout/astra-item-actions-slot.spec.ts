import { openShellConversation } from './shell-conversation-entry'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { makeCreateHabitsPreview } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import { makeOfferedTaskPreview } from '@orbit/shared/test-support/astra-offer-fixtures'
import { chatStreamEventSchema } from '@orbit/shared/types/chat'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import { expectFillShape, expectInteractionFill } from './label-interaction-fill'

for (const width of [320, 412, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : pt
    const name = locale === 'en'
      ? 'Read the books I chose to learn about all the places and people around the world before breakfast every morning'
      : 'Ler os livros que escolhi para aprender sobre todos os lugares e pessoas ao redor do mundo antes do café da manhã'
    const preview = makeCreateHabitsPreview(2)
    preview.expiresAtUtc = '2099-01-01T00:00:00Z'
    preview.items = preview.items!.map((item, index) => index === 0 ? { ...item, entityName: name, fields: [...item.fields.map(field => ({ ...field, entityName: name, newValue: name, proposedValue: name })), { ...item.fields[0]!, entityName: name, field: 'due_time', newValue: '09:00', proposedValue: '09:00', valueType: 'time' }] } : item)
    const event = chatStreamEventSchema.parse({ type: 'final', response: { aiMessage: messages.chat.operation.approve, actions: [], pendingOperations: [preview] } })

    test.describe(`Astra typed item trailing action at ${width} in ${locale}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 } })

      test('keeps the action beside the first line and reveals the full name in its editor', async ({ page, context }) => {
        await context.route(`${LAYOUT_ORIGIN}${API.chat.stream}`, route => route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(event)}\n\n` }))
        await page.goto('/')
        await openShellConversation(page, width, messages)
        const conversation = page.locator('[data-shell-conversation="overlay"]')
        await conversation.locator('[data-composer-input]').fill(name)
        await conversation.getByRole('button', { name: messages.shell.composer.send, exact: true }).click()
        const labelControl = conversation.getByRole('button', { name, exact: true })
        const action = conversation.getByRole('button', { name: `${messages.chat.operation.remove} ${name}`, exact: true })
        await expect(labelControl).toBeVisible()
        await expect(action).toBeVisible()
        await expect(labelControl).toHaveAccessibleName(name)
        await page.evaluate(() => document.fonts.ready)
        const geometry = await action.evaluate((control, name) => {
          const label = [...document.querySelectorAll<HTMLElement>('[data-personal-text]')].find(element => element.textContent === name)!
          let row = label.parentElement!
          while (!row.contains(control)) row = row.parentElement!
          const labelBounds = label.getBoundingClientRect()
          const actionBounds = control.getBoundingClientRect()
          const metaBounds = row.querySelector('[data-preview-item-meta]')!.getBoundingClientRect()
          const disclosure = [...row.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === name)!.getBoundingClientRect()
          const lineHeight = parseFloat(getComputedStyle(label).lineHeight)
          return { nameLeft: labelBounds.left, metaLeft: metaBounds.left, disclosureLeft: disclosure.left, disclosureRight: disclosure.right, rowLeft: row.getBoundingClientRect().left, direction: getComputedStyle(row).flexDirection, branches: row.children.length, firstLineTop: labelBounds.top, firstLineBottom: labelBounds.top + lineHeight, labelHeight: labelBounds.height, lineHeight, labelRight: labelBounds.right, actionLeft: actionBounds.left, actionCenter: actionBounds.top + actionBounds.height / 2, actionBottom: actionBounds.bottom, rowBottom: row.getBoundingClientRect().bottom }
        }, name)
        expect(geometry.nameLeft).toBeCloseTo(geometry.metaLeft, 1)
        expect(geometry.nameLeft - geometry.disclosureLeft).toBeCloseTo(64, 1)
        expect(geometry.disclosureLeft).toBeGreaterThanOrEqual(geometry.rowLeft + 2)
        expect(geometry.disclosureRight + 2).toBeLessThanOrEqual(geometry.actionLeft)
        expect(geometry.direction).toBe('row')
        expect(geometry.branches).toBe(2)
        expect(geometry.actionCenter).toBeGreaterThanOrEqual(geometry.firstLineTop - 0.5)
        expect(geometry.actionCenter).toBeLessThanOrEqual(geometry.firstLineBottom + 0.5)
        expect(geometry.labelHeight).toBeLessThanOrEqual(geometry.lineHeight * 2 + 0.5)
        expect(geometry.labelRight).toBeLessThanOrEqual(geometry.actionLeft)
        expect(geometry.actionBottom).toBeLessThanOrEqual(geometry.rowBottom)
        await expectInteractionFill(labelControl)
        await page.keyboard.press('Tab')
        await labelControl.focus()
        await expect(labelControl).toBeFocused()
        await expectFillShape(labelControl, 'focus')
        await expect(labelControl).not.toHaveAttribute('aria-expanded')
        await labelControl.click()
        const titleInput = conversation.getByRole('textbox', { name: messages.chat.operation.field.title, exact: true })
        await expect(titleInput).toHaveValue(name)
        await expect(titleInput).toBeFocused()
        await titleInput.press('Escape')
        await expect(labelControl).toBeFocused()
        await expect(titleInput).toHaveCount(0)
        await expect(action).toBeVisible()
      })
    })
  }
}

for (const width of [320, 1280]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : pt
    const preview = makeOfferedTaskPreview()
    preview.expiresAtUtc = '2099-01-01T00:00:00Z'
    const name = preview.items![0]!.entityName
    const event = chatStreamEventSchema.parse({ type: 'final', response: { aiMessage: '', actions: [], pendingOperations: [preview] } })

    test.describe(`Astra suggested task at ${width} in ${locale}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { uses24HourClock: true } })

      test('shows one task, icon and reminder within the preview bounds', async ({ page, context }) => {
        await context.route(`${LAYOUT_ORIGIN}${API.chat.stream}`, route => route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(event)}\n\n` }))
        await page.goto('/')
        await openShellConversation(page, width, messages)
        const conversation = page.locator('[data-shell-conversation="overlay"]')
        await conversation.locator('[data-composer-input]').fill(name)
        await conversation.getByRole('button', { name: messages.shell.composer.send, exact: true }).click()
        const card = conversation.locator('[data-conversation-block]').filter({ has: page.getByRole('heading', { name: messages.habits.form.newTask, exact: true }) })
        await expect(card).toBeVisible()
        await expect(card.locator('[data-preview-item-meta]')).toHaveCount(1)
        await expect(card.getByRole('group', { name: messages.chat.preview.proposed, exact: true })).toHaveCount(1)
        await expect(card.getByText('🎆', { exact: true })).toHaveCount(1)
        const summary = card.locator('[data-preview-item-meta]')
        await expect(summary).toHaveText(locale === 'en'
          ? 'Dec 31, 2026 · at 20:30 · Remind me the same day at 19:30'
          : '31 de dez. de 2026 · às 20:30 · Lembrar no mesmo dia às 19:30')
        await expect(card).not.toContainText(/True|False|\[\{|reminder_enabled|scheduled_reminders/)
        await page.evaluate(() => document.fonts.ready)
        const geometry = await summary.evaluate(meta => {
          const range = document.createRange()
          range.selectNodeContents(meta)
          const bounds = meta.getBoundingClientRect()
          const fragments = Array.from(range.getClientRects())
          const card = meta.closest('[data-conversation-block]')!
          const cardBounds = card.getBoundingClientRect()
          return { cardLeft: cardBounds.left, cardRight: cardBounds.right, overflow: card.scrollWidth > card.clientWidth,
            clipped: fragments.some(rect => rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || rect.bottom > bounds.bottom + 1) }
        })
        expect(geometry.cardLeft).toBeGreaterThanOrEqual(0)
        expect(geometry.cardRight).toBeLessThanOrEqual(width)
        expect(geometry.overflow).toBe(false)
        expect(geometry.clipped).toBe(false)
        await expect(card.getByRole('button', { name: messages.chat.operation.edit, exact: true })).toBeVisible()
      })
    })
  }
}
