import { getShellConversationEntry } from './shell-conversation-entry'
import { showTodayRows } from './today-rows'
import { setLayoutFixtureSession } from './profile-session'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { formatCatalogMessage } from '../support/messages'
import { test } from './upgrade-fixtures'

const habitTitle = 'Rotina da casa'
const habits = createPaginatedSchema(habitScheduleItemSchema).parse({
  ...emptyHabitsPageFixture,
  items: [makeHabitScheduleItem({ title: habitTitle, children: [], hasSubHabits: false, isOverdue: true })],
  totalCount: 1,
})

for (const width of [412, 1280]) {
  for (const [locale, words] of [['pt-BR', pt], ['en', en]] as const) {
    for (const atLimit of [false, true]) {
      test.describe(`empty conversation suggestions in ${locale} at ${width}px, at limit ${atLimit}`, () => {
        const profile = profileSchema.parse({ ...profileFixture, language: locale,
          aiMessagesUsed: atLimit ? profileFixture.aiMessagesLimit : 0 })
        test.use({ appLocale: locale, layoutProfile: profile, viewport: { width, height: 915 } })
        test.beforeEach(async ({ context }) => {
          await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
          await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habits }])
        })

        test('keeps the empty introduction chip-free and lets the composer own the suggestion set', async ({ page }) => {
          await page.goto('/')
          await showTodayRows(page)
          await expect(page.locator(`[data-habit-title="${habitTitle}"]`)).toBeVisible()
          await getShellConversationEntry(page, width, words).click()
          const conversation = page.locator('[data-shell-conversation="overlay"]')
          await expect(conversation).toBeVisible()
          const empty = conversation.getByRole('feed', { name: words.chat.title })
          const strip = conversation.getByRole('group', { name: words.shell.composer.suggestionsLabel, exact: true })
          if (atLimit) {
            await expect(strip).toHaveCount(0)
            const composer = conversation.locator('[data-composer-root]')
            await expect(composer).toHaveAttribute('data-state', 'atLimit')
            await expect(composer.getByText(formatCatalogMessage(locale, 'shell.composer.limit.reason', { allowance: profile.aiMessagesLimit }), { exact: true })).toBeVisible()
            await expect(conversation.getByText(words.chat.empty.title, { exact: true })).toHaveCount(0)
            await expect(empty.getByRole('button')).toHaveCount(0)
          } else {
            await expect(empty.getByText(words.chat.empty.title, { exact: true })).toBeVisible()
            await expect(empty.getByRole('button')).toHaveCount(0)
            await expect(conversation.getByRole('button', { name: words.chat.templates.browse, exact: true })).toBeVisible()
            await expect(empty.getByText(words.aiDisclosure.notMedicalAdvice, { exact: true })).toBeVisible()
            await expect(strip).toHaveCount(1)
            await expect(strip.getByRole('button').first()).toBeVisible()
            expect(await strip.getByRole('button').count()).toBeGreaterThanOrEqual(3)
            const stripBounds = await strip.boundingBox()
            const inputBounds = await conversation.getByRole('textbox').boundingBox()
            expect(stripBounds).not.toBeNull()
            expect(inputBounds).not.toBeNull()
            expect(stripBounds!.y + stripBounds!.height).toBeLessThanOrEqual(inputBounds!.y)
          }
        })
      })
    }
  }
}
