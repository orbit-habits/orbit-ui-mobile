import { createTranslator } from 'next-intl'
import { readExpandedControlGeometry } from './expanded-control-geometry'
import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockCalendarSyncEvent } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { calendarAutoSyncStateSchema, calendarEventsResponseSchema, userCalendarsSchema } from '@orbit/shared/types/calendar'
import { calendarMonthResponseSchema, habitDetailSchema, habitMetricsSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectInteractionFill } from './label-interaction-fill'
import { readControlPaint } from './control-paint'
import { setLayoutProfileSession } from './profile-session'
import { test } from './upgrade-fixtures'

const date = '2026-09-04'
const habit = habitDetailSchema.parse({ ...makeHabitDetail(), isBadHabit: true })
const schedule = makeHabitScheduleItem({ id: habit.id, title: habit.title, dueDate: date, scheduledDates: [date], children: [], hasSubHabits: false })
const calendars = userCalendarsSchema.parse([{ id: 'family', name: 'Family calendar', accessRole: 'owner', primary: false, backgroundColor: null, isSynced: true }])
const events = calendarEventsResponseSchema.parse(['Walk', 'Read'].map((title, index) => createMockCalendarSyncEvent({ id: `event-${index}`, title, calendarName: '', startDate: date, startTime: null, endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] })))
const metrics = habitMetricsSchema.parse({ currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 100, monthlyCompletionRate: 100, totalCompletions: 1, lastCompletedDate: null })

async function assertReadOnlyColumnRow(row: Locator) {
  await expect(row).toHaveClass(/\borbit-list-row-column\b/)
  await expect(row.locator('.orbit-list-row-body')).toHaveCount(0)
  const body = row.locator(':scope > div')
  const fill = body.locator(':scope > .orbit-list-row-outset[data-slot="list-row-body"]')
  await expect(body).toHaveCount(1)
  await expect(fill).toHaveCount(1)
  await expect(fill).toHaveAttribute('aria-hidden', 'true')
  await expect(body.getByRole('button').or(body.getByRole('link')).or(body.getByRole('switch'))).toHaveCount(0)
  const geometry = await body.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const fill = element.querySelector<HTMLElement>(':scope > .orbit-list-row-outset')!
    const paint = fill.getBoundingClientRect()
    const title = element.querySelector<HTMLElement>('[data-slot="list-row-title"]')!
    const description = element.querySelector<HTMLElement>('[data-slot="list-row-description"]')
    const content = element.querySelector<HTMLElement>('[data-slot="list-row-content"]')!
    const first = element.querySelector('[data-slot="list-row-icon"]') ?? title
    const last = element.querySelector('[data-slot="list-row-trailing"]') ?? element.querySelector('[data-slot="list-row-value"]') ?? title
    const style = getComputedStyle(element)
    const fillStyle = getComputedStyle(fill)
    return { title: title.textContent!, tag: element.tagName, role: element.getAttribute('role'), tabIndex: element.tabIndex,
      contentStart: first.getBoundingClientRect().left - bounds.left, contentEnd: bounds.right - last.getBoundingClientRect().right,
      outsetStart: bounds.left - paint.left, outsetEnd: paint.right - bounds.right, radius: fillStyle.borderRadius, pointerEvents: fillStyle.pointerEvents,
      minHeight: style.minHeight, paddingStart: style.paddingBlockStart, paddingEnd: style.paddingBlockEnd, border: parseFloat(style.borderBottomWidth),
      gap: parseFloat(getComputedStyle(content).gap), descriptionGap: description ? description.getBoundingClientRect().top - title.getBoundingClientRect().bottom : null,
      supporting: Boolean(description) || Boolean(element.querySelector('[data-personal-text]') && element.querySelector('[data-slot="list-row-value"]')) }
  })
  expect(geometry).toMatchObject({ tag: 'DIV', role: null, tabIndex: -1, radius: '12px', pointerEvents: 'none',
    minHeight: geometry.supporting ? '68px' : '52px', paddingStart: '12px', paddingEnd: '12px', border: 0, gap: 12 })
  for (const [key, expected] of Object.entries({ contentStart: 0, contentEnd: 0, outsetStart: 8, outsetEnd: 8 })) {
    expect(Math.abs(geometry[key as 'contentStart' | 'contentEnd' | 'outsetStart' | 'outsetEnd'] - expected), geometry.title).toBeLessThanOrEqual(0.5)
  }
  if (geometry.descriptionGap !== null) expect(Math.abs(geometry.descriptionGap - 4)).toBeLessThanOrEqual(0.5)
}

async function assertRow(row: Locator) {
  await row.scrollIntoViewIfNeeded()
  const owner = row.locator('.orbit-list-row-body')
  if (await row.evaluate((element) => element.classList.contains('orbit-list-row-column')) && !await owner.count()) {
    await assertReadOnlyColumnRow(row)
    return
  }
  const paint = await (await owner.count() ? owner : row.locator('[data-slot="list-row-body"]')).evaluate(readControlPaint)
  const geometry = await row.evaluate((element, bounds) => {
    const body = element.querySelector<HTMLElement>('[data-slot="list-row-body"]')!
    const title = element.querySelector<HTMLElement>('[data-slot="list-row-title"]')!
    const description = element.querySelector<HTMLElement>('[data-slot="list-row-description"]')
    const content = element.querySelector<HTMLElement>('[data-slot="list-row-content"]')!
    const first = element.querySelector('[data-slot="list-row-icon"]') ?? title
    const last = element.querySelector('[data-slot="list-row-chevron"]') ?? element.querySelector('[data-slot="list-row-trailing"]') ?? element.querySelector('[data-slot="list-row-value"]') ?? title
    const style = getComputedStyle(body)
    return { title: title.textContent!, field: element.classList.contains('orbit-list-row-field'), start: first.getBoundingClientRect().left - bounds.left, end: bounds.right - last.getBoundingClientRect().right,
      minHeight: style.minHeight, paddingStart: style.paddingBlockStart, paddingEnd: style.paddingBlockEnd, border: parseFloat(style.borderBottomWidth),
      gap: parseFloat(getComputedStyle(content).gap), descriptionGap: description ? description.getBoundingClientRect().top - title.getBoundingClientRect().bottom : null,
      chevronWidth: element.querySelector('[data-slot="list-row-chevron"]')?.getBoundingClientRect().width,
      supporting: Boolean(description) || Boolean(element.querySelector('[data-personal-text]') && element.querySelector('[data-slot="list-row-value"]')) }
  }, paint.target)
  const inset = geometry.field ? 8 : 16
  expect(Math.abs(geometry.start - inset), geometry.title).toBeLessThanOrEqual(0.5)
  expect(Math.abs(geometry.end - inset), geometry.title).toBeLessThanOrEqual(0.5)
  expect(geometry).toMatchObject({ minHeight: geometry.supporting ? '68px' : '52px', paddingStart: '12px', paddingEnd: '12px', border: 0, gap: 12 })
  if (geometry.descriptionGap !== null) expect(Math.abs(geometry.descriptionGap - 4)).toBeLessThanOrEqual(0.5)
  if (geometry.chevronWidth !== undefined) expect(geometry.chevronWidth).toBe(24)
  const name = new RegExp(geometry.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const control = row.getByRole('switch', { name }).or(row.getByRole('button', { name })).or(row.getByRole('link', { name })).first()
  if (await control.count() && await control.isEnabled()) await expectInteractionFill(control)
}

async function assertPersonalCheckRow(body: Locator) {
  const geometry = await body.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const label = element.querySelector('.orbit-check-row-label')!
    const labelBounds = label.getBoundingClientRect()
    const labelContent = label.closest('[data-personal-text-action]')!.querySelector('[data-personal-text-content]')!
    const labelStyle = getComputedStyle(labelContent)
    const calendarDay = label.getAttribute('data-variant') === 'calendar-day'
    const control = element.querySelector(calendarDay ? '[data-slot="calendar-day-circle"]' : '[data-slot="checkbox-box"]')!.getBoundingClientRect()
    const style = getComputedStyle(element)
    return { start: labelBounds.left - bounds.left, end: bounds.right - control.right,
      minHeight: style.minHeight, paddingStart: calendarDay ? style.paddingBlockStart : labelStyle.paddingBlockStart, paddingEnd: calendarDay ? style.paddingBlockEnd : labelStyle.paddingBlockEnd,
      gap: control.left - labelBounds.right, textGap: parseFloat(labelStyle.gap),
      calendarDay,
      labelMinHeight: labelStyle.minHeight, labelPaddingStart: labelStyle.paddingBlockStart, labelPaddingEnd: labelStyle.paddingBlockEnd,
      labelTop: labelBounds.top - bounds.top, labelBottom: labelBounds.bottom - bounds.bottom,
      border: parseFloat(style.borderBottomWidth), supporting: labelContent.children.length + label.children.length > 2 }
  })
  expect(Math.abs(geometry.start - 16)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(geometry.end - (geometry.calendarDay ? 16 : 20))).toBeLessThanOrEqual(0.5)
  expect(geometry).toMatchObject({ minHeight: geometry.calendarDay || geometry.supporting ? '68px' : '52px', gap: 16, textGap: 4, border: 0 })
  if (geometry.calendarDay) {
    await expect(body.locator('[data-slot="calendar-day-circle"]')).toHaveCount(1)
    await expect(body.locator('[data-slot="checkbox-box"]')).toHaveCount(0)
    expect(geometry).toMatchObject({ paddingStart: '0px', paddingEnd: '0px', labelPaddingStart: '12px', labelPaddingEnd: '12px', labelMinHeight: '68px' })
    expect(Math.abs(geometry.labelTop)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(geometry.labelBottom)).toBeLessThanOrEqual(0.5)
  } else {
    expect(geometry).toMatchObject({ paddingStart: '12px', paddingEnd: '12px' })
  }
  for (const control of await body.getByRole('button').or(body.getByRole('checkbox')).all()) {
    if (await control.isEnabled()) await expectInteractionFill(control)
  }
}

async function assertRows(surface: Locator) {
  const rows = surface.locator('.orbit-list-row-shell')
  await expect(rows.first()).toBeVisible()
  expect(await rows.count()).toBeGreaterThan(0)
  for (const row of await rows.all()) if (await row.isVisible()) await assertRow(row)
  for (const body of await surface.locator('[data-slot="list-row-body"]:has(> [data-personal-text-action] > .orbit-check-row-label)').all()) {
    if (await body.isVisible()) await assertPersonalCheckRow(body)
  }
}

async function assertColumnRows(surface: Locator) {
  expect(await surface.evaluate((element) => [element, ...element.querySelectorAll('*')].filter((node) => {
    const style = getComputedStyle(node)
    const bounds = node.getBoundingClientRect()
    const clipped = style.clip !== 'auto' || style.clipPath !== 'none'
    if (clipped && bounds.width <= 1 && bounds.height <= 1) return false
    return parseFloat(style.marginInlineStart) < 0 || parseFloat(style.marginInlineEnd) < 0
  }).map((node) => node.outerHTML))).toEqual([])
  for (const row of await surface.locator('.orbit-list-row-column').all()) {
    if (!await row.isVisible()) continue
    if (!await row.locator('.orbit-list-row-body').count()) {
      await assertReadOnlyColumnRow(row)
      continue
    }
    const paint = await row.locator('.orbit-list-row-body').evaluate(readControlPaint)
    const alignment = await row.evaluate((element, fill) => {
      const content = element.getBoundingClientRect()
      const first = element.querySelector('[data-slot="list-row-icon"]') ?? element.querySelector('[data-slot="list-row-title"]')!
      return { field: element.classList.contains('orbit-list-row-field'), contentStart: first.getBoundingClientRect().left - content.left, outsetStart: content.left - fill.left, outsetEnd: fill.right - content.right }
    }, paint.target)
    const expectedAlignment = alignment.field ? { contentStart: 8, outsetStart: 0, outsetEnd: 0 } : { contentStart: 0, outsetStart: 16, outsetEnd: 16 }
    for (const [key, expected] of Object.entries(expectedAlignment)) expect(Math.abs(alignment[key as keyof typeof expectedAlignment] - expected)).toBeLessThanOrEqual(0.5)
  }
}

async function readLeadingX(disclosure: Locator) {
  return disclosure.locator('[data-slot="list-row-icon"]').evaluate((icon) => icon.getBoundingClientRect().left - icon.closest('.orbit-list-row-shell')!.getBoundingClientRect().left)
}

function setRowSession(width: number, locale: 'en' | 'pt-BR', pro: boolean) {
  const profile = profileSchema.parse({ ...profileFixture, language: locale, themePreference: 'dark', plan: pro ? 'pro' : 'free', hasProAccess: pro, isTrialActive: false, hasGoogleConnection: true, marketingEmailConsent: true })
  test.use({ viewport: { width, height: 915 }, appLocale: locale, subscriptionState: pro ? 'stripe' : 'free', layoutProfile: profile, layoutCalendars: calendars })
  test.beforeEach(async ({ context }) => {
    await setLayoutProfileSession(context, profile, calendars)
    const responses: ReadonlyArray<readonly [string, unknown]> = [
      [API.profile.get, profile], [API.habits.get(habit.id), habit], [API.habits.logs(habit.id), []], [API.habits.metrics(habit.id), metrics],
      [API.calendar.events, events],
      [API.calendar.autoSyncState, calendarAutoSyncStateSchema.parse({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true })],
      [API.habits.calendarMonth, calendarMonthResponseSchema.parse({ habits: [schedule], logs: {} })],
    ]
    for (const [path, response] of responses) await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path, (route) => route.fulfill({ json: response }))
  })
}

for (const width of [412, 1352]) for (const locale of ['en', 'pt-BR'] as const) for (const pro of [false, true]) {
  const words = locale === 'en' ? en : ptBR

  // WHY: Only the classic create form has a disclosure row, and only the classic import ends on a list of the imported events. A guided import closes into a result. https://github.com/thomasluizon/orbit-tickets/issues/2640
  test.describe(`flag-off row geometry at ${width}px in ${locale}, Pro ${pro}`, () => {
    setRowSession(width, locale, pro)
    test.use({ guidedFlows: false })

    test('owns geometry across the classic create form disclosure and the imported events', async ({ page }) => {
      await page.goto('/habits/new')
      const form = page.locator('[data-habit-create-screen]')
      const createDisclosure = form.getByRole('button', { name: new RegExp(`^(${words.habits.form.moreDetails}|${words.habits.form.fewerDetails})$`) })
      await createDisclosure.click()
      await form.getByRole('switch', { name: words.habits.form.habitTypeAvoid, exact: true }).click()
      await expect(form.getByRole('switch', { name: words.habits.form.habitTypeAvoid, exact: true })).toBeChecked()
      await assertRows(form)
      await assertColumnRows(form)
      const leadingX = await readLeadingX(createDisclosure)

      await page.goto(`/habits/${habit.id}`)
      const detailDisclosure = page.locator('[data-habit-detail-content]').getByRole('button', { name: new RegExp(`^(${words.habits.detail.moreDetails}|${words.habits.detail.fewerDetails})$`) })
      await detailDisclosure.click()
      expect(Math.abs(await readLeadingX(detailDisclosure) - leadingX)).toBeLessThanOrEqual(0.5)
      if (!pro) return

      await page.goto('/calendar?import=1')
      const sheet = page.getByRole('dialog', { name: words.calendar.calendars.title, exact: true })
      await expect(sheet.locator('[data-slot="sheet-actions"]')).toBeVisible()
      const importText = createTranslator({ locale, messages: words })('calendar.importButton', { count: 2 })
      await sheet.getByRole('button', { name: importText, exact: true }).click()
      await expect(sheet.getByText(words.calendar.importDone, { exact: true })).toBeVisible()
      await assertRows(sheet)
      const imported = sheet.getByRole('button', { name: 'Walk', exact: true })
      const separators = await imported.evaluate((control) => {
        const group = control.closest('.orbit-list-row-shell')!.parentElement!.parentElement!
        return [...group.querySelectorAll<HTMLElement>('[aria-hidden="true"]')].filter((node) => node.style.height === '1px').length
      })
      expect(separators).toBe(1)
    })
  })

  test.describe(`row geometry at ${width}px in ${locale}, Pro ${pro}`, () => {
    setRowSession(width, locale, pro)

    test('owns geometry across the guided create flow rows', async ({ page, context }) => {
      await context.grantPermissions(['notifications'])
      const { flow, form } = words.habits
      const screen = page.locator('[data-question-flow]')
      const button = (name: string) => screen.getByRole('button', { name, exact: true })
      const rowTitles = screen.locator('[data-slot="list-row-title"]')

      await page.goto('/habits/new')
      await screen.getByRole('textbox', { name: flow.what.label, exact: true }).fill('Read a book')
      await button(flow.continue).click()
      await button(flow.when.today).click()
      await screen.getByRole('group', { name: flow.time.question, exact: true }).getByRole('button').first().click()
      await button(flow.reminder.yes).click()
      await screen.getByRole('button', { name: new RegExp(`^${flow.summary.reminder}, `) }).click()
      await expect(rowTitles).toHaveText([form.reminderAdd])
      await assertRows(screen)
      await button(flow.reminderKind.repeat).click()
      await expect(rowTitles).toHaveText([form.repeatAllDay])
      await assertRows(screen)

      await button(flow.continue).click()
      await button(flow.more).click()
      await screen.locator('[data-question-row]').filter({ hasText: flow.optional.avoid }).click()
      await button(flow.optional.yes).click()
      await expect(rowTitles).toHaveText([form.slipAlert])
      await expect(screen.getByRole('switch', { name: form.slipAlert, exact: true })).toHaveCount(pro ? 1 : 0)
      await expect(screen.locator('[data-slot="list-row-trailing"]').getByText(words.common.proBadge, { exact: true })).toHaveCount(pro ? 0 : 1)
      await expect(screen.locator('[data-slot="list-row-chevron"]')).toHaveCount(pro ? 0 : 1)
      await assertRows(screen)
    })

    test('owns geometry across details, Perfil and calendar surfaces', async ({ page }) => {
      await page.goto(`/habits/${habit.id}`)
      const detail = page.locator('[data-habit-detail-content]')
      const disclosure = detail.getByRole('button', { name: new RegExp(`^(${words.habits.detail.moreDetails}|${words.habits.detail.fewerDetails})$`) })
      await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
      await expect(disclosure).toHaveAttribute('aria-controls', 'habit-detail-fields')
      await disclosure.click()
      await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
      await expect(disclosure.locator('[data-slot="list-row-chevron"]')).toHaveCount(0)
      await expect(disclosure.locator('[data-slot="list-row-title"]')).toHaveCSS('font-weight', '400')
      const glyph = disclosure.locator('[data-slot="list-row-icon"] svg')
      await expect(glyph).toHaveAttribute('width', '24')
      const gap = await detail.locator('#habit-detail-fields').evaluate((fields) => fields.getBoundingClientRect().top - fields.previousElementSibling!.getBoundingClientRect().bottom)
      expect(Math.abs(gap - 12)).toBeLessThanOrEqual(0.5)
      await assertRows(detail)
      await assertColumnRows(detail)
      const titleControl = detail.getByRole('button', { name: words.habits.editHabit, exact: true })
      await titleControl.scrollIntoViewIfNeeded()
      const titleHit = await titleControl.evaluate(readExpandedControlGeometry)
      expect(titleHit.height).toBeGreaterThanOrEqual(48)
      expect(titleHit.edgeHits).toEqual([true, true, true, true])
      const edges = await detail.evaluate((element) => {
        const title = element.querySelector('h1 > [data-personal-text]')!
        const labels = [...element.querySelectorAll('[data-slot="list-row-title"]')]
        const icons = labels.filter((label) => label.closest('.orbit-list-row-shell')!.querySelector('[data-slot="list-row-icon"]')).map((label) => label.closest('.orbit-list-row-shell')!.querySelector('[data-slot="list-row-icon"]')!.getBoundingClientRect().left)
        const date = element.querySelector('[data-slot="date-row-label"]')
        return [title.getBoundingClientRect().left, ...icons, ...(date ? [date.getBoundingClientRect().left] : [])]
      })
      expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(2)

      for (const route of ['/profile', '/profile/account', '/profile/preferences', '/profile/ai', '/profile/notifications']) {
        await page.goto(route)
        await assertRows(page.locator('#orbit-main'))
      }
      await page.goto('/calendar')
      await page.getByTestId(`calendar-day-select-${date}`).click()
      await assertRows(page.locator('#orbit-main'))
      await page.goto('/calendar?import=1')
      const sheet = page.getByRole('dialog', { name: words.calendar.calendars.title, exact: true })
      await expect(sheet).toBeVisible()
      if (pro) {
        await assertRows(sheet)
        const checkbox = sheet.getByRole('checkbox', { name: 'Family calendar', exact: true })
        const label = sheet.getByRole('button', { name: 'Family calendar', exact: true })
        const inset = await checkbox.evaluate((control) => {
          const box = control.querySelector('[data-slot="checkbox-box"]')!.getBoundingClientRect()
          const body = control.closest('[data-slot="list-row-body"]')!.getBoundingClientRect()
          return body.right - box.right
        })
        expect(Math.abs(inset - 20)).toBeLessThanOrEqual(0.5)
        // WHY: the event rows and the import action can arrive after the calendar list, and each changes the sheet height, which can move the calendar row away from a pointer that stays still. https://github.com/thomasluizon/orbit-tickets/issues/2074
        await expect(sheet.locator('[data-slot="sheet-actions"]')).toBeVisible()
        await expectInteractionFill(checkbox)
        await expectInteractionFill(label)
      } else {
        await expect(page).toHaveURL(/\/calendar/)
        const proGate = sheet.getByRole('status').filter({ hasText: words.calendar.autoSync.proRequired })
        await expect(proGate).toHaveText(words.calendar.autoSync.proRequired)
        await expect(proGate).toBeVisible()
        await expect(sheet.getByRole('switch')).toHaveCount(0)
        await expect(sheet.getByRole('checkbox')).toHaveCount(0)
        await expect(sheet.locator('[data-slot="sheet-body"]').getByRole('button')).toHaveCount(0)
        await expect(sheet.locator('[data-slot="sheet-actions"]')).toHaveCount(0)
      }
    })
  })
}
