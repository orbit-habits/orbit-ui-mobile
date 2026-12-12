import { expect, type Page, type Locator } from '@playwright/test'
import { test } from './layout-test'
import { readExpandedControlGeometry } from './expanded-control-geometry'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitDetailSchema, habitMetricsSchema } from '@orbit/shared/types/habit'
import { goalSchema } from '@orbit/shared/types/goal'
import { tagListSchema } from '@orbit/shared/types/tag'
import { profileSchema } from '@orbit/shared/types/profile'
import { emptyGoalsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { measureFieldInset } from './field-inset-geometry'
import { setLayoutProfileSession } from './profile-session'

type Messages = typeof en | typeof ptBr

async function expectInsetBeforeAnswer(field: Locator) {
  const measured = await field.evaluate(measureFieldInset)
  expect(measured.paddingStart).toBe(16)
  expect(measured.inset - measured.borderStart).toBeCloseTo(16, 1)
}

async function expectVisibleFieldInsets(page: Page, messages: Messages, scope?: Locator) {
  await page.evaluate(() => document.fonts.ready)
  const rules = [
    { selector: '[data-input-root] input, [data-input-root] textarea, .form-input, [cmdk-input], [data-hour-cycle], [data-habit-phrase-field] textarea', padding: 16 },
    { selector: '[data-composer-input]', padding: 8 },
    { selector: `input[aria-label=${JSON.stringify(messages.habits.form.tagName)}]`, padding: 12 },
    { selector: `input[aria-label^=${JSON.stringify(messages.habits.form.checklistItemLabel.split('{n}')[0])}]`, padding: 8 },
  ]
  const fields = (scope ?? page).locator('input:visible:not([type="file"]):not([autocomplete="one-time-code"]), textarea:visible')
  const identities = await fields.evaluateAll(elements => elements.map(element => {
    const field = element as HTMLInputElement | HTMLTextAreaElement
    const selector = ['[data-composer-input]', '[cmdk-input]', '[data-habit-phrase-field] textarea'].find(candidate => field.matches(candidate))
    const label = field.getAttribute('aria-label') ?? Array.from(field.labels ?? []).map(label => label.textContent.trim()).join(' ')
    return { selector, label, markup: field.outerHTML }
  }))
  expect(identities.length).toBeGreaterThan(0)
  for (const { selector, label, markup } of identities) {
    expect(selector || label, `a stable attribute or accessible name for every field: ${markup}`).toBeTruthy()
    const field = (selector ? (scope ?? page).locator(selector) : (scope ?? page).getByLabel(label, { exact: true })).and(fields).filter({ visible: true })
    await expect(field).toHaveCount(1)
    const expected = await field.evaluate((element, registry) => registry.find(rule => element.matches(rule.selector))?.padding, rules)
    expect(expected, `inventory entry for ${await field.getAttribute('aria-label') ?? await field.getAttribute('placeholder')}`).toBeDefined()
    const before = await field.evaluate(measureFieldInset)
    expect(before.paddingStart).toBe(expected)
    expect(before.inset - before.borderStart).toBeCloseTo(expected!, 1)
    if (await field.getAttribute('data-composer-input') !== null) continue
    await expect(field).toBeEnabled()
    const original = await field.inputValue()
    const value = await field.getAttribute('type') === 'number' ? '3'
      : await field.getAttribute('data-hour-cycle') ? original || '08:00' : 'M'
    await field.fill(value)
    const typed = await field.evaluate(measureFieldInset)
    expect(typed.inset - typed.borderStart).toBeCloseTo(expected!, 1)
    expect(typed.inset).toBeCloseTo(before.inset, 1)
    const foreground = await field.evaluate(element => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--fg-1)'
      element.parentElement!.append(probe)
      try { return { actual: getComputedStyle(element).color, expected: getComputedStyle(probe).color } }
      finally { probe.remove() }
    })
    expect(foreground.actual).toBe(foreground.expected)
    await field.fill(original)
  }
}

for (const [locale, messages] of [['en', en], ['pt-BR', ptBr]] as const) {
  for (const width of [320, 412, 1352]) {
    test.describe(`${locale} field inventory at ${width}px`, () => {
      test.use({ viewport: { width, height: 915 } })
      test.beforeEach(async ({ context }) => {
        await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
        await setLayoutProfileSession(context, profileSchema.parse({ ...profileFixture, language: locale }))
      })

      test('measures every visible field on /search', async ({ page }) => {
        await page.goto('/search')
        await expect(page.locator('[cmdk-input]')).toBeVisible()
        await expectVisibleFieldInsets(page, messages)
      })

      test.describe('/support', () => {
        test.use({ guidedFlows: true })
        test('measures every visible field on /support', async ({ page }) => {
          await page.goto('/support')
          await page.getByRole('button', { name: messages.profile.support.subjects.problem.option, exact: true }).click()
          await expect(page.getByLabel(messages.profile.support.message, { exact: true })).toBeVisible()
          await expectVisibleFieldInsets(page, messages)
        })
      })

      test('measures the habit detail composer and full editor fields', async ({ page, context }) => {
        const habit = habitDetailSchema.parse({ ...makeHabitDetail(), title: 'Routine', children: [] })
        const metrics = habitMetricsSchema.parse({ currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 100,
          monthlyCompletionRate: 100, totalCompletions: 1, lastCompletedDate: null })
        await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, route => route.fulfill({ json: habit }))
        await context.route(`${LAYOUT_ORIGIN}${API.habits.logs(habit.id)}`, route => route.fulfill({ json: [] }))
        await context.route(`${LAYOUT_ORIGIN}${API.habits.metrics(habit.id)}`, route => route.fulfill({ json: metrics }))
        await page.goto(`/habits/${habit.id}`)
        const title = page.locator('[data-habit-detail-content] h1')
        await expect(title).toHaveText(habit.title)
        const hit = await page.getByRole('button', { name: messages.habits.editHabit, exact: true }).evaluate(readExpandedControlGeometry)
        expect(hit.height).toBeGreaterThanOrEqual(48)
        expect(hit.edgeHits).toEqual([true, true, true, true])
        const composer = page.locator('[data-composer-input]:visible')
        await expect(composer).toBeVisible()
        const entry = composer.locator('xpath=ancestor::div[@data-composer-input-row]').locator('[data-open-conversation]')
        await expect(entry).toHaveAccessibleName(messages.todayAstra.openConversation)
        await expect(entry).not.toContainText(messages.nav.astra)
        await expect(entry.locator('[data-asset="orbit-mascot"]')).toHaveCount(1)
        const entryBounds = (await entry.boundingBox())!
        expect(entryBounds.width).toBeGreaterThanOrEqual(48)
        expect((await composer.evaluate(measureFieldInset)).pillInset).toBeCloseTo(8 + entryBounds.width + 8, 1)
        await expectVisibleFieldInsets(page, messages)
        await page.getByRole('button', { name: messages.habits.editHabit, exact: true }).click()
        const editor = page.getByRole('dialog', { name: messages.habits.editHabit, exact: true })
        const { flow, form } = messages.habits
        const button = (name: string) => editor.getByRole('button', { name, exact: true })
        const chip = (label: string) => editor.getByRole('button', { name: new RegExp(`^${label}, `) })
        await chip(flow.summary.title).click()
        await expect(editor.getByRole('textbox', { name: flow.what.label, exact: true })).toBeVisible()
        await expectVisibleFieldInsets(page, messages, editor)
        await button(flow.back).click()
        await chip(flow.summary.time).click()
        const startTime = editor.getByRole('textbox', { name: flow.time.freeLabel, exact: true })
        await expect(startTime).toHaveValue('')
        await expectInsetBeforeAnswer(startTime)
        await startTime.fill('08:00')
        await chip(flow.summary.duration).click()
        const endTime = editor.getByRole('textbox', { name: form.dueEndTime, exact: true })
        await endTime.fill('09:00')
        await expectVisibleFieldInsets(page, messages, editor)
        await button(flow.back).click()
        await button(flow.more).click()
        await editor.getByRole('list', { name: flow.more, exact: true }).locator('[data-question-row]').filter({ hasText: flow.optional.description }).click()
        await expect(editor.getByRole('textbox', { name: flow.optional.description, exact: true })).toBeVisible()
        await expectVisibleFieldInsets(page, messages, editor)
      })

      test('measures sentence, start and end time, checklist, description, tag and goal search fields', async ({ page, context }) => {
        const tags = tagListSchema.parse(Array.from({ length: 21 }, (_, index) => ({ id: `tag-${index}`, name: `Tag ${index}`, color: '#808080' })))
        const goals = Array.from({ length: 21 }, (_, index) => goalSchema.parse({
          id: `goal-${index}`, title: `Goal ${index}`, description: null, targetValue: 10, currentValue: 0,
          unit: 'times', type: 'Standard', status: 'Active', deadline: null, position: index,
          createdAtUtc: '2025-01-01T00:00:00Z', completedAtUtc: null, progressPercentage: 0, linkedHabits: [],
        }))
        const profile = profileSchema.parse({ ...profileFixture, language: locale })
        await setLayoutProfileSession(context, profile, undefined, tags)
        await context.route(url => url.pathname === API.goals.list, route => route.fulfill({ json: { ...emptyGoalsPageFixture, items: goals, totalCount: goals.length } }))
        await page.goto('/habits/new')
        const screen = page.locator('[data-habit-create-screen]')
        const { flow, form } = messages.habits
        const button = (name: string) => screen.getByRole('button', { name, exact: true })
        const chip = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}, `) })
        const textbox = (name: string) => screen.getByRole('textbox', { name, exact: true })
        await expect(textbox(flow.what.label)).toBeVisible()
        await expectVisibleFieldInsets(page, messages, screen)
        await textbox(flow.what.label).fill('Walk')
        await button(flow.continue).click()
        await expect(textbox(flow.when.freeLabel)).toBeVisible()
        await expectVisibleFieldInsets(page, messages, screen)
        await button(flow.when.today).click()
        const startTime = textbox(flow.time.freeLabel)
        await expect(startTime).toHaveAttribute('data-hour-cycle', profile.uses24HourClock ? 'h23' : 'h12')
        await expectInsetBeforeAnswer(startTime)
        await button(flow.time.none).click()
        await chip(flow.summary.time).click()
        await startTime.fill('08:00')
        await chip(flow.summary.duration).click()
        await textbox(form.dueEndTime).fill('09:00')
        await expectVisibleFieldInsets(page, messages, screen)
        await button(flow.back).click()
        await button(flow.more).click()
        const rows = screen.getByRole('list', { name: flow.more, exact: true }).locator('[data-question-row]')
        const openRow = (question: string) => rows.filter({ hasText: question }).click()
        await openRow(flow.optional.checklist)
        await screen.getByPlaceholder(form.checklistPlaceholder).fill('M')
        await screen.getByPlaceholder(form.checklistPlaceholder).press('Enter')
        await expectVisibleFieldInsets(page, messages, screen)
        await button(flow.back).click()
        await openRow(flow.optional.description)
        await expect(textbox(flow.optional.description)).toBeVisible()
        await expectVisibleFieldInsets(page, messages, screen)
        await button(flow.back).click()
        for (const [question, searchLabel] of [[flow.optional.tags, form.searchTags], [flow.optional.goals, form.searchGoals]] as const) {
          await openRow(question)
          const search = textbox(searchLabel)
          await expect(search).toBeVisible()
          await expectVisibleFieldInsets(page, messages, screen)
          expect((await search.evaluate(measureFieldInset)).minimumHeight).toBe(54)
          await button(flow.back).click()
        }
      })
    })
  }
}
