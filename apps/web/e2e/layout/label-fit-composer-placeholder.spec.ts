import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import en from '@orbit/shared/i18n/en.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectLabelsFit, markRequiredLabels, markUserText } from './label-fit-contract'
import { expectInteractionFill } from './label-interaction-fill'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'
import { composerPlaceholderFits } from './composer-column-paint'
import { getShellConversationEntry, waitForSettledAstraStack } from './shell-conversation-entry'

const title = 'Caminhar pelo bairro e cuidar da rotina com todos os detalhes '.repeat(3)
const habit = habitDetailSchema.parse({ ...makeHabitDetail(), title, children: [], checklistItems: [] })

async function expectPlaceholderFit(field: Locator, placeholder: string, short: string, fontScale: number) {
  await expect.poll(() => field.getAttribute('placeholder')).toMatch(new RegExp(`^(${[placeholder, short].map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`))
  await expect.poll(() => field.evaluate(composerPlaceholderFits, fontScale)).toBe(true)
}

for (const width of [320, 360, 384, 412]) {
  for (const [locale, words] of [['pt-BR', ptBR], ['en', en]] as const) {
    test.describe(`composer placeholder in ${locale} at ${width}px`, () => {
      const profile = profileSchema.parse({ ...profileFixture, language: locale, aiMessagesUsed: 0 })
      test.use({ appLocale: locale, layoutProfile: profile, viewport: { width, height: 915 } })
      test.beforeEach(async ({ context }) => {
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, route => route.fulfill({ json: habit }))
      })

      test('grows in the conversation opened from Hoje, then follows typed text', async ({ page }) => {
        await page.goto('/')
        await expect(page.locator('[data-shell-bottom] [data-composer-root]')).toHaveCount(0)
        await waitForSettledAstraStack(page)
        await getShellConversationEntry(page, width, words).click()
        const conversation = page.getByRole('dialog', { name: 'Orbit', exact: true })
        const field = conversation.locator('[data-composer-input]')
        const heading = conversation.getByRole('heading', { level: 1, name: words.shell.composer.placeholder, exact: true })
        await expect(heading).toBeVisible()
        await heading.evaluate((element) => element.setAttribute('data-layout-wraps', ''))
        await markRequiredLabels(heading)
        await expectLabelsFit(page, conversation)
        for (const fontScale of [1, 1.5, 2]) {
          await page.evaluate(scale => { document.documentElement.style.fontSize = `${16 * scale}px` }, fontScale)
          await expectPlaceholderFit(field, words.shell.composer.placeholder, words.shell.composer.placeholderShort, fontScale)
        }
        const placeholderHeight = await field.evaluate(element => element.clientHeight)
        await field.fill('Oi')
        await expect(field).toHaveValue('Oi')
        await expect.poll(async () => field.evaluate(element => element.clientHeight)).toBe(72)
        const draft = 'Mensagem com todos os detalhes da rotina\n'.repeat(12)
        await field.fill(draft)
        await expect(field).toHaveValue(draft)
        await expect.poll(async () => field.evaluate(element => element.clientHeight)).toBe(264)
        expect(await field.evaluate(element => element.scrollHeight)).toBeGreaterThan(264)
        await field.fill('')
        await expect.poll(async () => field.evaluate(element => element.clientHeight)).toBe(placeholderHeight)
      })

      test('grows with the habit detail placeholder', async ({ page }) => {
        await page.goto(`/habits/${habit.id}`)
        await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
        await markUserText(page, [title])
        const composer = page.locator('[data-shell-bottom] [data-composer-root]')
        await expect(composer).toHaveAttribute('data-state', 'idle')
        await page.evaluate(() => document.fonts.ready)
        await expect(composer.getByRole('button')).toHaveCount(2)
        for (const fontScale of [1, 1.5, 2, 1]) {
          await page.evaluate(scale => { document.documentElement.style.fontSize = `${16 * scale}px` }, fontScale)
          await expectPlaceholderFit(composer.locator('[data-composer-input]'), words.habits.detail.askAstra, words.habits.detail.askAstra, fontScale)
        }
      })
    })
  }
}
