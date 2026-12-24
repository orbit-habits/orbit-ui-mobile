import { getShellConversationEntry, waitForSettledAstraStack } from './shell-conversation-entry'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createPaginatedSchema, habitDetailSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectLabelsFit, markRequiredLabels, markUserText } from './label-fit-contract'
import { expectInteractionFill } from './label-interaction-fill'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const title = 'Caminhar pelo bairro e cuidar da rotina da casa com todos os detalhes '.repeat(3)
const habit = habitDetailSchema.parse({ ...makeHabitDetail(), title, children: [], checklistItems: [] })
const habits = createPaginatedSchema(habitScheduleItemSchema).parse({
  ...emptyHabitsPageFixture,
  items: [makeHabitScheduleItem({ id: habit.id, title, children: [], hasSubHabits: false,
    dueDate: '2026-09-04', scheduledDates: ['2026-09-04'], isOverdue: true }),
    makeHabitScheduleItem({ id: 'completed-habit', title: 'Rotina concluída', children: [],
      hasSubHabits: false, isCompleted: true, dueDate: '2026-09-04', scheduledDates: ['2026-09-04'] }),
    makeHabitScheduleItem({ id: 'parent-habit', title: 'Rotina com etapas',
      dueDate: '2026-09-04', scheduledDates: ['2026-09-04'] }),
  ],
  totalCount: 3,
})

for (const width of [320, 360, 384, 412, 1100, 1440]) {
  for (const [locale, words] of [['pt-BR', ptBR], ['en', en]] as const) {
    test.describe(`conversation labels in ${locale} at ${width}px`, () => {
      const profile = profileSchema.parse({ ...profileFixture, language: locale,
        lastCompletionDate: null, aiMessagesUsed: 0, currentStreak: 0 })
      test.use({ appLocale: locale, layoutProfile: profile, viewport: { width, height: 915 } })
      test.beforeEach(async ({ context }) => {
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habits }])
        await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, route => route.fulfill({ json: habit }))
      })

      test('keeps the empty heading and suggestions whole with a peek at the gutter', async ({ page }) => {
        await page.goto('/')
        await waitForSettledAstraStack(page)
        await getShellConversationEntry(page, width, words).click()
        const conversation = page.getByRole('dialog', { name: 'Orbit', exact: true })
        const heading = conversation.getByRole('heading', { level: 1, name: words.shell.composer.placeholder, exact: true })
        await expect(heading).toBeVisible()
        await heading.evaluate((element) => element.setAttribute('data-layout-wraps', ''))
        await markRequiredLabels(heading)
        const suggestions = conversation.getByRole('group', { name: words.shell.composer.suggestionsLabel, exact: true }).getByRole('button')
        await markRequiredLabels(suggestions)
        expect(await suggestions.count()).toBeGreaterThanOrEqual(3)
        await expectLabelsFit(page, conversation)
        for (const chip of await suggestions.all()) {
          const bounds = (await chip.boundingBox())!
          expect(bounds.x).toBeGreaterThanOrEqual(0)
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
          expect(bounds.height).toBeGreaterThanOrEqual(44)
        }
        await suggestions.first().focus()
        await expectInteractionFill(suggestions.first())
      })

      test('keeps the habit page ideas whole in the conversation opened from it, and out of the page', async ({ page }) => {
        await page.goto(`/habits/${habit.id}`)
        const heading = page.getByRole('heading', { name: title, exact: true })
        await expect(heading).toBeVisible()
        await markUserText(page, [title])
        await expect(page.getByRole('group', { name: words.shell.composer.suggestionsLabel, exact: true })).toHaveCount(0)
        await getShellConversationEntry(page, width, words).click()
        const conversation = page.getByRole('dialog', { name: 'Orbit', exact: true })
        const labels = Object.values(words.shell.composer.chips.habitDetail)
        const ideas = conversation.getByRole('group', { name: words.shell.composer.suggestionsLabel, exact: true }).getByRole('button')
        await expect(ideas).toHaveCount(labels.length)
        for (const label of labels) {
          const idea = conversation.getByRole('button', { name: label, exact: true })
          await expect(idea).toHaveCount(1)
          await expect(idea).toHaveText(label)
        }
        await markRequiredLabels(ideas)
        await conversation.getByRole('heading', { level: 1 }).evaluateAll((elements) => { for (const element of elements) element.setAttribute('data-layout-wraps', '') })
        await expectLabelsFit(page, conversation)
        for (const idea of await ideas.all()) {
          const bounds = (await idea.boundingBox())!
          expect(bounds.x).toBeGreaterThanOrEqual(0)
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
          expect(bounds.height).toBeGreaterThanOrEqual(44)
        }
        await ideas.first().focus()
        await expectInteractionFill(ideas.first())
      })
    })
  }
}
