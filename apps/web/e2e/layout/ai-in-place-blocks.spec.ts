import { openShellConversation } from './shell-conversation-entry'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { chatStreamEventSchema } from '@orbit/shared/types/chat'
import { calendarEventsResponseSchema } from '@orbit/shared/types/calendar'
import { profileSchema } from '@orbit/shared/types/profile'
import { formatAPIDate } from '@orbit/shared/utils'
import { ICON_ACTION_START_HANG } from '@orbit/shared/theme'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import { onLiveNode } from './on-live-node'
import { readTargetGeometry } from './press-shape-helpers'

for (const width of [320, 412, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : pt
    test.describe(`Orbit in-place blocks at ${width} in ${locale}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: profileSchema.parse({ ...profileFixture, language: locale, plan: 'pro', hasProAccess: true, aiMessagesUsed: 0 }) })
      test('keeps day and calendar targets at the touch floor', async ({ page, context }) => {
        const date = formatAPIDate(new Date())
        const habits = Array.from({ length: 25 }, (_, index) => createMockHabitScheduleItem({ id: `habit-${index}`, title: `Walk with the neighborhood group ${index}`, dueDate: date }))
        const events = calendarEventsResponseSchema.parse([{ id: 'event-one', title: 'Walk with the neighborhood group before the planning meeting', description: null, startDate: date, startTime: '13:00', endTime: '14:00', isRecurring: false, recurrenceRule: null, reminders: [] }])
        await context.route(`${LAYOUT_ORIGIN}${API.habits.list}?*`, route => route.fulfill({ json: { ...emptyHabitsPageFixture, items: habits, totalCount: habits.length } }))
        await context.route(`${LAYOUT_ORIGIN}${API.calendar.events}?*`, route => route.fulfill({ json: events }))
        await context.route(`${LAYOUT_ORIGIN}${API.chat.stream}`, route => {
          const event = chatStreamEventSchema.parse({ type: 'final', response: { actions: [], aiMessage: '', parts: [
            { type: 'block', kind: 'daySummary', block: { date, due: 25, done: 0, completionRate: 0, overdueCount: 0, currentStreak: 0, surfaceId: 'today', totalRows: 25, rows: habits.map(habit => ({ id: habit.id, title: habit.title, emoji: null, depth: 0, isBadHabit: false, status: 'today' })) } },
            { type: 'block', kind: 'calendar', block: { events: [{ id: events[0]!.id, title: events[0]!.title, start: `${date}T13:00:00`, end: null, isAllDay: false }], surfaceId: 'calendar' } },
          ] } })
          return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(event)}\n\n` })
        })
        await page.goto('/')
        await openShellConversation(page, width, messages)
        const conversation = page.locator('[data-shell-conversation="overlay"]')
        await conversation.locator('[data-composer-input]').fill('How is my day and calendar?')
        await conversation.getByRole('button', { name: messages.shell.composer.send, exact: true }).click()
        const blocks = conversation.getByRole('feed').locator('[data-conversation-block]')
        await expect(blocks).toHaveCount(2)
        await expect(blocks.first()).toHaveAttribute('data-state', 'resting')
        await expect(blocks.last()).toHaveAttribute('data-state', 'resting')
        const targets = blocks.locator('button[aria-label]')
        expect(await targets.count()).toBeGreaterThanOrEqual(41)
        for (const target of await targets.all()) {
          const { hit } = await onLiveNode(target, () => readTargetGeometry(target))
          expect(hit.width).toBeGreaterThanOrEqual(48)
          expect(hit.height).toBeGreaterThanOrEqual(48)
        }
        const sideways = await blocks.evaluateAll((elements, hang) => elements.map((element) => {
          const box = element.getBoundingClientRect()
          const edgeIcons = [...element.querySelectorAll<HTMLElement>('.k-ways-row > [data-icon-only]:first-child')]
          const outside = [...element.querySelectorAll<HTMLElement>('*')].filter((child) => {
            const bounds = child.getBoundingClientRect()
            const hasWords = [...child.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
            const start = edgeIcons.includes(child) ? box.left + hang : box.left
            return bounds.width > 0 && !child.closest('.sr-only') && (hasWords || child.matches('button, a, [role]')) && (bounds.left < start - 0.5 || bounds.right > box.right + 0.5)
          }).map((child) => `${child.tagName.toLowerCase()}.${String(child.className).split(' ')[0]} ${Math.round(child.getBoundingClientRect().left - box.left)}..${Math.round(child.getBoundingClientRect().right - box.right)}`)
          const scrollers = [...element.querySelectorAll<HTMLElement>('*')].filter((child) => child.scrollWidth > child.clientWidth + 1 && getComputedStyle(child).overflowX !== 'visible').map((child) => String(child.className).split(' ')[0])
          const glyphsOffEdge = edgeIcons.map((icon) => Math.round(icon.querySelector('svg')!.getBoundingClientRect().left - box.left)).filter((offset) => offset !== 0)
          return { outside, scrollers, glyphsOffEdge }
        }), ICON_ACTION_START_HANG)
        expect(sideways, 'no word or target leaves its block, except the press area of a first icon action whose glyph starts on the text edge, and no scroller inside it moves sideways')
          .toEqual([{ outside: [], scrollers: [], glyphsOffEdge: [] }, { outside: [], scrollers: [], glyphsOffEdge: [] }])
      })
    })
  }
}
