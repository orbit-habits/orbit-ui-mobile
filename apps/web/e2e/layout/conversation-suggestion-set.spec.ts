import { openShellConversation } from './shell-conversation-entry'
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
          await openShellConversation(page, width, words)
          const conversation = page.locator('[data-shell-conversation="overlay"]')
          await expect(conversation).toBeVisible()
          await expect(conversation.getByRole('heading', { level: 1 })).toHaveAccessibleName(words.chat.title)
          const heading = conversation.getByRole('heading', { level: 2 })
          const strip = conversation.getByRole('group', { name: words.shell.composer.suggestionsLabel, exact: true })
          await expect(conversation.getByText(words.aiDisclosure.notMedicalAdvice, { exact: true })).toBeVisible()
          if (atLimit) {
            await expect(strip).toHaveCount(0)
            await expect(conversation.locator('[data-composer-root]')).toHaveCount(0)
            await expect(heading).toBeVisible()
            await expect(heading).not.toHaveText(words.shell.composer.placeholder)
          } else {
            await expect(heading).toHaveText(words.shell.composer.placeholder)
            await expect(conversation.getByRole('feed')).toHaveCount(0)
            const thread = conversation.getByTestId('conversation-thread')
            await expect(thread).toBeAttached()
            await expect(thread.getByRole('button')).toHaveCount(0)
            await expect(conversation.getByRole('button', { name: words.common.options, exact: true })).toBeVisible()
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
