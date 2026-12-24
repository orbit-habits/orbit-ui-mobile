import { openShellConversation } from './shell-conversation-entry'
import { showTodayRows } from './today-rows'
import { expect } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'

const habits = createPaginatedSchema(habitScheduleItemSchema).parse({
  ...emptyHabitsPageFixture,
  items: [makeHabitScheduleItem({ title: 'Rotina da casa', children: [], hasSubHabits: false, isOverdue: true })],
  totalCount: 1,
})
const VIEWPORTS = [
  { width: 1352, height: 600 },
  { width: 1352, height: 677 },
  { width: 1352, height: 915 },
  { width: 600, height: 677 },
  { width: 320, height: 600 },
]

for (const [locale, messages] of [['en', en], ['pt-BR', pt]] as const) {
  for (const viewport of VIEWPORTS) {
    test.describe(`${locale} empty Astra conversation at ${viewport.width} by ${viewport.height}`, () => {
      test.use({ viewport })

      test('keeps the title, the room for Orbit and the disclosure clear of the composer', async ({ page, context }) => {
        await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
        await setLayoutProfileSession(context, profileSchema.parse({ ...profileFixture, language: locale }))
        await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habits }])
        await page.goto('/')
        await showTodayRows(page)
        await expect(page.locator('[data-habit-title="Rotina da casa"]')).toBeVisible()
        await openShellConversation(page, viewport.width, messages)
        const conversation = page.locator('[data-shell-conversation="overlay"]')
        await expect(conversation).toBeVisible()
        const heading = conversation.getByRole('heading', { name: messages.shell.composer.placeholder, exact: true })
        await expect(heading).toBeVisible()
        await expect(conversation.getByRole('group', { name: messages.shell.composer.suggestionsLabel, exact: true })).toHaveCount(1)
        await page.evaluate(() => document.fonts.ready)

        const disclosure = conversation.getByText(messages.aiDisclosure.notMedicalAdvice, { exact: true })
        await expect(disclosure).toBeVisible()
        const [header, title, note, sky, composer] = await Promise.all([
          conversation.locator('[data-conversation-header]').boundingBox(),
          heading.boundingBox(),
          disclosure.boundingBox(),
          conversation.locator('.cv-sky').boundingBox(),
          conversation.locator('[data-composer-root]').boundingBox(),
        ])
        expect(title!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 0.5)
        expect(sky!.height).toBeGreaterThanOrEqual(84 - 0.5)
        expect(sky!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 0.5)
        expect(title!.y).toBeGreaterThanOrEqual(sky!.y + sky!.height - 0.5)
        expect(composer!.y - (note!.y + note!.height)).toBeGreaterThanOrEqual(16 - 0.5)
      })
    })
  }
}
