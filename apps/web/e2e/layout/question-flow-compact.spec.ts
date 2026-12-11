import { expect, type Locator, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const WIDE = { headerControl: 40, control: 44, question: 22, mascot: 48, orbitLine: 14 } as const
const PHONE = { headerControl: 48, optionCard: 56, question: 22, mascot: 48, orbitLine: 14 } as const
const VIEWPORTS = [
  { width: 1280, height: 800, wide: true },
  { width: 1440, height: 900, wide: true },
  { width: 375, height: 812, wide: false },
] as const

const guidedConfig = {
  ...DEFAULT_CONFIG,
  features: { ...DEFAULT_CONFIG.features, orbit_guided_flows: { enabled: true, planRequirement: null } },
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function openReminderKindStep(page: Page, messages: typeof en) {
  const flow = messages.habits.flow
  await page.goto('/habits/new')
  await page.getByRole('textbox', { name: flow.what.label }).fill('Call John')
  await page.getByRole('button', { name: flow.continue, exact: true }).click()
  await page.getByRole('group', { name: flow.when.question, exact: true }).getByRole('button', { name: flow.when.today, exact: true }).click()
  await page.getByRole('group', { name: flow.time.question, exact: true }).getByRole('button').first().click()
  await page.getByRole('button', { name: flow.reminder.yes, exact: true }).click()
  await page.getByRole('button', { name: new RegExp(`^${escapeRegExp(flow.summary.reminder)}`) }).first().click()
  const kind = page.getByRole('group', { name: flow.reminderKind.question, exact: true })
  await kind.getByRole('button', { name: flow.reminderKind.scheduled, exact: true }).click()
  await expect(kind).toBeVisible()
  await expect(page.locator('[data-question-flow] h1')).toHaveText(flow.reminderKind.question)
  return kind
}

async function expectOptionColumnsFromCardBoxes(group: Locator, wide: boolean) {
  const layout = await group.evaluate((element) => {
    const options = [...element.querySelectorAll('[data-option-card]')].map((card) => card.getBoundingClientRect())
    return { groupWidth: element.getBoundingClientRect().width, widths: options.map((box) => box.width), lefts: options.map((box) => Math.round(box.left)) }
  })
  expect(new Set(layout.lefts).size).toBe(wide ? 2 : 1)
  if (!wide) for (const width of layout.widths) expect(width).toBeCloseTo(layout.groupWidth, 0)
}

async function boxesOf(locator: Locator): Promise<Array<{ width: number; height: number }>> {
  return locator.evaluateAll((elements) => elements.map((element) => {
    const { width, height } = element.getBoundingClientRect()
    return { width, height }
  }))
}

for (const locale of ['en', 'pt-BR'] as const) {
  const messages = locale === 'en' ? en : ptBR
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const { wide, ...viewport } of VIEWPORTS) {
      test.describe(`question flow compact, ${locale}, ${colorScheme}, ${viewport.width} by ${viewport.height}`, () => {
        test.use({ appLocale: locale, colorScheme, viewport })

        test('sizes the header, the question, the options and the primary action, and asks no one-option day question', async ({ page, context }) => {
          const profile = profileSchema.parse({ ...profileFixture, language: locale, themePreference: colorScheme })
          await context.grantPermissions(['notifications'])
          await setLayoutFixtureSession(context, [
            { path: API.profile.get, body: profile },
            { path: API.config.get, body: guidedConfig },
          ])
          const kind = await openReminderKindStep(page, messages)
          const flow = page.locator('[data-question-flow]')

          const controls = await boxesOf(flow.locator('header button'))
          expect(controls).toHaveLength(2)
          for (const control of controls) {
            expect(control.width).toBeCloseTo(wide ? WIDE.headerControl : PHONE.headerControl, 0)
            expect(control.height).toBeCloseTo(wide ? WIDE.headerControl : PHONE.headerControl, 0)
          }

          const question = await flow.locator('h1').evaluate((heading) => getComputedStyle(heading).fontSize)
          expect(question).toBe(`${wide ? WIDE.question : PHONE.question}px`)

          const orbit = await flow.locator('[data-flow-orbit-group]').evaluate((group) => {
            const mascot = group.querySelector('svg')!.getBoundingClientRect()
            const line = group.querySelector('p')
            return { mascot: mascot.width, lineSize: line ? getComputedStyle(line).fontSize : null }
          })
          expect(orbit.mascot).toBeCloseTo(wide ? WIDE.mascot : PHONE.mascot, 0)
          if (orbit.lineSize) expect(orbit.lineSize).toBe(`${wide ? WIDE.orbitLine : PHONE.orbitLine}px`)

          const cards = await boxesOf(kind.locator('[data-option-card]'))
          expect(cards.length).toBeGreaterThanOrEqual(2)
          for (const card of cards) expect(card.height).toBeCloseTo(wide ? WIDE.control : PHONE.optionCard, 0)

          await expectOptionColumnsFromCardBoxes(kind, wide)

          if (wide) {
            const primary = await boxesOf(flow.locator('[data-flow-primary] button'))
            expect(primary).toHaveLength(1)
            expect(primary[0]!.height).toBeCloseTo(WIDE.control, 0)
          }

          if (viewport.height === 900) {
            const scroll = await flow.locator('[data-flow-scroll]').evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }))
            expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight)
          }

          await expect(flow.getByRole('heading', { name: messages.habits.form.scheduledReminder, exact: true })).toHaveCount(0)
          await expect(flow.getByRole('radiogroup', { name: messages.habits.form.scheduledReminder, exact: true })).toHaveCount(0)
          await expect(flow.getByRole('radio', { name: messages.habits.form.scheduledReminderSameDay, exact: true })).toHaveCount(0)
        })
      })
    }
  }
}
