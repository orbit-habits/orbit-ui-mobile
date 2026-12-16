import { expect, type Locator, type Page } from '@playwright/test'
import { addDays, format } from 'date-fns'
import { LAYOUT_FIXED_TIME } from './clock.mjs'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { calendarMonthResponseSchema, habitDetailSchema, habitMetricsSchema } from '@orbit/shared/types/habit'
import { inspectControlAccentRings } from './focus-indicators'
import { completeInstallOnboarding } from './install-onboarding'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'

const FOCUSED_SELECTED_RINGS = 2

async function expectRings(control: Locator, count: number) {
  await expect(control).toBeVisible()
  await expect.poll(async () => (await inspectControlAccentRings(control)).length).toBe(count)
}

async function expectQuickOptionFocusRing(control: Locator) {
  await expect.poll(() => control.evaluate((element) => {
    const probe = document.createElement('span')
    probe.style.color = getComputedStyle(element).getPropertyValue('--fg-1')
    document.body.append(probe)
    const foreground = getComputedStyle(probe).color
    probe.remove()
    return getComputedStyle(element).boxShadow.split(/,(?![^()]*\))/).filter((shadow) => shadow.includes(foreground) && shadow.includes('inset') && /\b2px\b/.test(shadow)).length
  })).toBe(1)
}

async function keyboardFocus(page: Page, control: Locator) {
  await control.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(control).toBeFocused()
  await expect.poll(() => control.evaluate((element) => element === document.activeElement && element.matches(':focus-visible'))).toBe(true)
}

async function checkChoice(page: Page, control: Locator, alternative: Locator) {
  const selectionAttribute = await control.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-pressed'
  await alternative.click()
  await expect(alternative).toHaveAttribute(selectionAttribute, 'true')
  await expect(control).toHaveAttribute(selectionAttribute, 'false')
  await expectRings(control, 0)
  await control.hover()
  await expectRings(control, 0)
  if (await control.evaluate((element) => (element as HTMLElement).tabIndex >= 0)) {
    await keyboardFocus(page, control)
    await expectRings(control, 1)
    await alternative.click()
  }
  await control.click()
  await expect(control).toHaveAttribute(selectionAttribute, 'true')
  await expectRings(control, 1)
  await control.hover()
  await expectRings(control, 1)
  await keyboardFocus(page, control)
  await expectRings(control, FOCUSED_SELECTED_RINGS)
}

async function checkQuickOptions(page: Page, selected: Locator, other: Locator) {
  await expect(selected).toHaveAttribute('aria-pressed', 'true')
  await expect(other).toHaveAttribute('aria-pressed', 'false')
  await expectRings(other, 0)
  await other.hover()
  await expectRings(other, 0)
  await keyboardFocus(page, other)
  await expectRings(other, 0)
  await expectQuickOptionFocusRing(other)
  await expectRings(selected, 1)
  await selected.hover()
  await expectRings(selected, 1)
  await keyboardFocus(page, selected)
  await expectRings(selected, 1)
  await expectQuickOptionFocusRing(selected)
}

async function checkToggle(page: Page, control: Locator) {
  if (await control.getAttribute('aria-pressed') === 'true') await control.click()
  await expect(control).toHaveAttribute('aria-pressed', 'false')
  await expectRings(control, 0)
  await control.hover()
  await expectRings(control, 0)
  await keyboardFocus(page, control)
  await expectRings(control, 1)
  await page.keyboard.press('Space')
  await expect(control).toHaveAttribute('aria-pressed', 'true')
  await expectRings(control, FOCUSED_SELECTED_RINGS)
  await page.keyboard.press('Tab')
  await expectRings(control, 1)
  await control.hover()
  await expectRings(control, 1)
  await keyboardFocus(page, control)
  await expectRings(control, FOCUSED_SELECTED_RINGS)
}

async function checkEmoji(page: Page, words: typeof en) {
  const opener = page.getByRole('button', { name: words.habits.form.emojiOpenPicker, exact: true })
  await opener.click()
  const picker = page.getByRole('dialog', { name: words.habits.form.emojiPickerTitle, exact: true })
  await checkToggle(page, picker.locator('button.chip').first())
  const option = picker.getByRole('option').first()
  await expect(option).toHaveAttribute('aria-selected', 'false')
  await expectRings(option, 0)
  await option.hover()
  await expectRings(option, 0)
  await picker.getByRole('textbox').click()
  await keyboardFocus(page, option)
  await expectRings(option, 1)
  await page.keyboard.press('Space')
  await expect(picker).toHaveCount(0)
  await opener.click()
  const selected = picker.getByRole('option', { selected: true }).first()
  await expectRings(selected, 1)
  await selected.hover()
  await expectRings(selected, 1)
  await keyboardFocus(page, selected)
  await expectRings(selected, FOCUSED_SELECTED_RINGS)
  await page.keyboard.press('Escape')
}

for (const width of [412, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    for (const theme of ['dark', 'light'] as const) {
      const words = locale === 'en' ? en : ptBR
      test.describe(`one selection and focus indicator at ${width}, ${locale}, ${theme}`, () => {
        test.use({ appLocale: locale, subscriptionState: 'free', layoutProfile: { themePreference: theme }, viewport: { width, height: 915 } })

        test('calendar segments keep one ring through every arrow-key selection', async ({ page, context }) => {
          await completeInstallOnboarding(page)
          await context.route(`${LAYOUT_ORIGIN}${API.habits.calendarMonth}*`, (route) => route.fulfill({ json: calendarMonthResponseSchema.parse({ habits: [], logs: {} }) }))
          await page.goto('/calendar')
          await expect(page.getByTestId('calendar-grid-card')).toBeVisible()
          const month = page.getByRole('radio', { name: words.calendar.view.month, exact: true })
          const labels = [words.calendar.view.month, words.calendar.view.week, words.calendar.view.range, words.calendar.view.agenda]
          for (let index = 0; index < labels.length; index += 1) {
            await checkChoice(page, page.getByRole('radio', { name: labels[index], exact: true }), page.getByRole('radio', { name: labels[(index + 1) % labels.length], exact: true }))
          }
          await month.click()
          await keyboardFocus(page, month)
          for (const label of [words.calendar.view.week, words.calendar.view.range, words.calendar.view.agenda, words.calendar.view.month]) {
            await page.keyboard.press('ArrowRight')
            const segment = page.getByRole('radio', { name: label, exact: true })
            await expect(segment).toBeFocused()
            await expect(segment).toHaveAttribute('aria-checked', 'true')
            await expectRings(segment, FOCUSED_SELECTED_RINGS)
          }
        })

        test('timezone options keep their selection ring inside focus', async ({ page }) => {
          await completeInstallOnboarding(page)
          await page.goto('/profile/preferences')
          await page.getByRole('button', { name: words.profile.settingsRows.timezone, exact: false }).click()
          const sheet = page.getByRole('dialog')
          await sheet.getByRole('searchbox').fill('America')
          const selected = sheet.locator('[data-option-card][aria-pressed="true"]')
          const results = sheet.locator('[data-option-group]').last().locator('[data-option-card]')
          await checkQuickOptions(page, selected, results.first())
          await keyboardFocus(page, results.first())
          await page.keyboard.press('ArrowDown')
          await expect(results.nth(1)).toBeFocused()
          await expect(results.nth(1)).toHaveAttribute('aria-pressed', 'false')
          await expectRings(results.nth(1), 0)
          await expectQuickOptionFocusRing(results.nth(1))
          await expectRings(selected, 1)
        })

        test('upgrade interval switch keeps its selected ring under focus', async ({ page }) => {
          await completeInstallOnboarding(page)
          await page.goto('/upgrade')
          const radios = page.getByRole('radiogroup').getByRole('radio')
          await checkChoice(page, radios.nth(0), radios.nth(1))
        })

        test('habit flow days, emoji choices, reminders and time options keep one ring', async ({ page }) => {
          await completeInstallOnboarding(page)
          await page.goto('/habits/new')
          const flow = page.locator('[data-habit-create-screen]')
          const button = (name: string | RegExp) => flow.getByRole('button', { name, exact: true })
          await flow.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill(locale === 'en' ? 'Read every Monday' : 'Ler toda segunda-feira')
          await button(words.habits.flow.continue).click()
          await button(words.habits.flow.time.none).click()
          await button(new RegExp(`^${words.habits.flow.summary.when}, `)).click()
          await checkToggle(page, button(words.dates.daysLong.tuesday))
          await button(words.habits.flow.back).click()
          await checkEmoji(page, words)
          await button(new RegExp(`^${words.habits.flow.summary.reminder}, `)).click()
          const scheduled = button(words.habits.flow.reminderKind.scheduled)
          await checkQuickOptions(page, button(words.habits.flow.reminder.no), scheduled)
          await scheduled.click()
          const reminders = flow.getByRole('radiogroup', { name: words.habits.form.scheduledReminder, exact: true }).getByRole('radio')
          await checkChoice(page, reminders.nth(0), reminders.nth(1))
          await button(`${words.habits.form.scheduledReminderTime}: ${words.common.selectTime}`).click()
          const times = page.getByRole('dialog', { name: words.common.selectTime, exact: true }).getByRole('radiogroup', { name: words.common.hours, exact: true }).getByRole('radio')
          await checkChoice(page, times.nth(0), times.nth(1))
        })

        test('full habit editor frequency units and day pills keep one ring', async ({ page, context }) => {
          await completeInstallOnboarding(page)
          const habit = habitDetailSchema.parse({ ...makeHabitDetail(), days: ['Monday'], frequencyUnit: 'Day', frequencyQuantity: 1 })
          const metrics = habitMetricsSchema.parse({ currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 100, monthlyCompletionRate: 100, totalCompletions: 1, lastCompletedDate: null })
          await context.route(`${LAYOUT_ORIGIN}${API.habits.get(habit.id)}`, (route) => route.fulfill({ json: habit }))
          await context.route(`${LAYOUT_ORIGIN}${API.habits.logs(habit.id)}`, (route) => route.fulfill({ json: [] }))
          await context.route(`${LAYOUT_ORIGIN}${API.habits.metrics(habit.id)}`, (route) => route.fulfill({ json: metrics }))
          await page.goto(`/habits/${habit.id}`)
          await page.getByRole('button', { name: words.habits.editHabit, exact: true }).click()
          const fields = page.getByRole('dialog', { name: words.habits.editHabit, exact: true })
          await fields.getByRole('button', { name: new RegExp(`^${words.habits.flow.summary.when}, `) }).click()
          const monday = fields.getByRole('button', { name: words.dates.daysLong.monday, exact: true })
          const tuesday = fields.getByRole('button', { name: words.dates.daysLong.tuesday, exact: true })
          await expectRings(monday, 1)
          await monday.hover()
          await expectRings(monday, 1)
          await keyboardFocus(page, monday)
          await expectRings(monday, FOCUSED_SELECTED_RINGS)
          await expectRings(tuesday, 0)
          await tuesday.hover()
          await expectRings(tuesday, 0)
          await keyboardFocus(page, tuesday)
          await expectRings(tuesday, 1)
          const units = fields.getByRole('radiogroup', { name: words.habits.form.unit, exact: true })
          await checkChoice(page, units.getByRole('radio', { name: words.habits.form.unitDay, exact: true }), units.getByRole('radio', { name: words.habits.form.unitWeek, exact: true }))
          await checkToggle(page, tuesday)
        })

        test('onboarding starters, schedule modes and days share the focus rule', async ({ page, context }) => {
          await context.clearCookies()
          await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }, { name: 'orbit_theme_mode', value: theme, url: LAYOUT_ORIGIN }])
          await page.emulateMedia({ colorScheme: theme })
          await page.goto('/onboarding')
          await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`))
          const popup = page.getByRole('dialog')
          const skipIntro = popup.getByRole('button', { name: words.onboarding.flow.guided.intro.skip, exact: true })
          await expect(skipIntro).toBeVisible()
          await skipIntro.click()
          const starter = popup.locator('[data-option-card]').first()
          await expectRings(starter, 0)
          await starter.hover()
          await expectRings(starter, 0)
          await keyboardFocus(page, starter)
          await expectQuickOptionFocusRing(starter)
          await starter.click()
          await popup.getByRole('button', { name: new RegExp(`^${words.onboarding.flow.guided.summary.mode}`, 'u') }).click()
          const modes = popup.getByRole('group', { name: words.onboarding.flow.when.scheduleMode, exact: true }).locator('[data-option-card]')
          const mode = modes.first()
          await expect(mode).toHaveAttribute('aria-pressed', 'true')
          await expectRings(mode, 1)
          await expectRings(modes.nth(1), 0)
          await keyboardFocus(page, mode)
          await expectQuickOptionFocusRing(mode)
          await mode.click()
          await checkToggle(page, popup.getByRole('button', { name: words.onboarding.flow.when.daysLong.monday, exact: true }))
        })

        test('goal type options and DateField today keep one indicator', async ({ page }) => {
          await completeInstallOnboarding(page)
          await page.goto('/habits/new')
          const flow = page.locator('[data-habit-create-screen]')
          const button = (name: string | RegExp) => flow.getByRole('button', { name, exact: true })
          await flow.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill('Walk')
          await button(words.habits.flow.continue).click()
          await button(words.habits.flow.when.today).click()
          await button(words.habits.flow.time.none).click()
          await button(words.habits.flow.more).click()
          await button(new RegExp(`^${words.habits.flow.optional.goals.replace('?', '\\?')}`)).click()
          await button(words.habits.form.createGoal).click()
          const goal = page.getByRole('dialog', { name: words.goals.create, exact: true })
          await goal.locator('input[name="goal-title"]').fill('Read')
          await goal.locator('input[name="goal-title"]').press('Enter')
          const types = goal.getByRole('group', { name: words.goals.form.typeQuestion, exact: true })
          const standard = types.getByRole('button', { name: words.goals.form.typeStandard, exact: true })
          const streak = types.getByRole('button', { name: words.goals.form.typeStreak, exact: true })
          await checkQuickOptions(page, standard, streak)
          await streak.click()
          const back = goal.getByRole('button', { name: words.habits.flow.back, exact: true })
          await back.click()
          await expectRings(streak, 1)
          await expectRings(standard, 0)
          await standard.click()
          await goal.locator('input[name="goal-target"]').fill('5')
          await goal.locator('input[name="goal-unit"]').fill('books')
          await goal.locator('input[name="goal-unit"]').press('Enter')
          await goal.locator('button[aria-haspopup="dialog"]').click()
          const datePicker = page.getByRole('dialog', { name: words.common.selectDate, exact: true })
          const today = datePicker.locator(`button[data-day="${LAYOUT_FIXED_TIME.slice(0, 10)}"]`)
          await expect(today).toBeFocused()
          await expectRings(today, 1)
          await today.click()
          await back.click()
          await goal.locator('button[aria-haspopup="dialog"]').click()
          await expect(today).toBeFocused()
          await expectRings(today, 0)
          await keyboardFocus(page, today)
          await expectRings(today, 1)
          await page.keyboard.press('ArrowRight')
          const tomorrow = datePicker.locator(`button[data-day="${format(addDays(new Date(LAYOUT_FIXED_TIME), 1), 'yyyy-MM-dd')}"]`)
          await expect(tomorrow).toBeFocused()
          await expectRings(tomorrow, 1)
          await expectRings(today, 0)
          await tomorrow.click()
          await back.click()
          await goal.locator('button[aria-haspopup="dialog"]').click()
          await expectRings(today, 1)
          await today.hover()
          await expectRings(today, 1)
          await keyboardFocus(page, tomorrow)
          await page.keyboard.press('ArrowLeft')
          await expect(today).toBeFocused()
          await expectRings(today, 1)
        })
      })
    }
  }
}

test.describe('compact calendar track geometry', () => {
  test.use({ appLocale: 'pt-BR', viewport: { width: 320, height: 915 } })
  test('follows the inset geometry and keeps every pt-BR label whole', async ({ page, context }) => {
    await completeInstallOnboarding(page)
    await context.route(`${LAYOUT_ORIGIN}${API.habits.calendarMonth}*`, (route) => route.fulfill({ json: calendarMonthResponseSchema.parse({ habits: [], logs: {} }) }))
    await page.goto('/calendar')
    await expect(page.getByTestId('calendar-grid-card')).toBeVisible()
    const track = page.getByRole('radiogroup', { name: ptBR.calendar.view.switchLabel, exact: true })
    await expect(async () => {
      const geometry = await track.evaluate((element) => {
        const style = getComputedStyle(element)
        const probe = document.createElement('span')
        probe.style.backgroundColor = 'var(--bg-well)'
        element.appendChild(probe)
        const well = getComputedStyle(probe).backgroundColor
        probe.remove()
        return { padding: style.padding, gap: style.gap, radius: style.borderRadius, fill: style.backgroundColor, well, shadow: style.boxShadow, segments: [...element.querySelectorAll('button')].map((button) => {
          const label = button.querySelector('span')!
          const range = document.createRange(); range.selectNodeContents(label)
          return { top: button.getBoundingClientRect().top, radius: getComputedStyle(button).borderRadius, height: button.getBoundingClientRect().height, width: label.getBoundingClientRect().width, labelWidth: range.getBoundingClientRect().width, lines: range.getClientRects().length }
        }) }
      })
      expect(geometry).toMatchObject({ padding: '4px 0px', gap: '8px', radius: '12px', shadow: 'none' })
      expect(geometry.fill).toBe(geometry.well)
      expect(geometry.segments).toHaveLength(4)
      expect(new Set(geometry.segments.map((segment) => segment.top)).size).toBe(1)
      for (const segment of geometry.segments) {
        expect(segment.radius).toBe('8px')
        expect(segment.height).toBeGreaterThanOrEqual(48)
        expect(segment.lines).toBe(1)
        expect(segment.labelWidth).toBeLessThanOrEqual(segment.width)
      }
    }).toPass({ timeout: 15_000 })
  })
})
