import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { calendarMonthResponseSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { formatBillingDate } from '../../components/upgrade/styles'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { billingDetailsFixture } from '../../test-support/hermetic/mock-api/fixtures/subscriptions'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectCalendarDayLinkFocus } from './calendar-day-link-focus'
import { setLayoutProfileSession } from './profile-session'
import { test } from './upgrade-fixtures'

const selectedDate = '2026-09-04'
const calendarMonth = calendarMonthResponseSchema.parse({
  habits: [makeHabitScheduleItem({ children: [], hasSubHabits: false, dueDate: selectedDate, scheduledDates: [selectedDate] })],
  logs: {},
})

async function expectTouchPressFeedback(control: Locator) {
  await expect(control).toBeVisible()
  await control.scrollIntoViewIfNeeded()
  const page = control.page()
  expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true)
  await control.evaluate((element) => element.setAttribute('data-test-touch-control', 'true'))
  const paint = () => control.evaluate((element) => { const style = getComputedStyle(element); return [style.opacity, style.backgroundColor, style.color, style.transform].join('|') })
  const session = await page.context().newCDPSession(page)
  await session.send('DOM.enable')
  await session.send('CSS.enable')
  const { root } = await session.send('DOM.getDocument', { depth: 0 })
  const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-test-touch-control]' })
  try {
    const rest = await paint()
    await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] })
    await expect.poll(paint, { message: 'the press changes the paint of the control' }).not.toBe(rest)
  } finally {
    await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
    await session.detach()
  }
}

for (const width of [412, 1280]) {
  for (const themePreference of ['light', 'dark'] as const) {
    test.describe(`pt-BR calendar day link at ${width}px in ${themePreference}`, () => {
      const profile = profileSchema.parse({ ...profileFixture, language: 'pt-BR', themePreference })
      test.use({ appLocale: 'pt-BR', viewport: { width, height: 915 }, layoutProfile: profile })
      test.beforeEach(async ({ context }) => {
        await setLayoutProfileSession(context, profile)
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth,
          (route) => route.fulfill({ json: calendarMonth }))
      })

      test('hover underlines the title of the row and the row stays inside the content edges', async ({ page }) => {
        await page.goto('/calendar')
        const link = page.getByRole('link', { name: ptBR.calendar.goToDay, exact: true })
        await expect(link).toHaveAttribute('href', `/?date=${selectedDate}`)
        const title = link.locator('.k-txt b')
        await expect(title).toHaveCSS('text-decoration-line', 'none')
        if (width >= 1024) {
          await link.hover()
          await expect(title).toHaveCSS('text-decoration-line', 'underline')
        }
        const edges = await link.evaluate((row) => { const box = row.getBoundingClientRect(); const content = row.closest('[data-shell-page-content]')!.getBoundingClientRect(); return { left: box.left - content.left, right: content.right - box.right, height: box.height } })
        expect(edges.left).toBeGreaterThanOrEqual(-0.5)
        expect(edges.right).toBeGreaterThanOrEqual(-0.5)
        expect(edges.height).toBeGreaterThanOrEqual(44)
      })

      test('keyboard focus follows the row radius without clipping', async ({ page }) => {
        await page.goto('/calendar')
        const link = page.getByRole('link', { name: ptBR.calendar.goToDay, exact: true })
        await expectCalendarDayLinkFocus(link)
      })
    })
  }
}

for (const themePreference of ['light', 'dark'] as const) {
  test.describe(`pt-BR touch ListRow fills in ${themePreference}`, () => {
    const profile = profileSchema.parse({ ...profileFixture, language: 'pt-BR', themePreference })
    test.use({ appLocale: 'pt-BR', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, layoutProfile: profile })
    test.beforeEach(async ({ context }) => {
      await setLayoutProfileSession(context, profile)
      await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth,
        (route) => route.fulfill({ json: calendarMonth }))
    })

    test('touch press dims the routed calendar day row', async ({ page }) => {
      await page.goto('/calendar')
      const link = page.getByRole('link', { name: ptBR.calendar.goToDay, exact: true })
      await expect(link).toHaveAttribute('href', `/?date=${selectedDate}`)
      await expectTouchPressFeedback(link)
    })

    test.describe('invoice download action', () => {
      test.use({ subscriptionState: 'stripe' })

      test('touch press dims the separate ListRow action', async ({ page }) => {
        await page.goto('/upgrade')
        const invoice = billingDetailsFixture.recentInvoices![0]!
        const label = ptBR.upgrade.billing.invoices.downloadDated.replace('{date}', formatBillingDate(invoice.date, 'pt-BR'))
        const action = page.getByRole('button', { name: label, exact: true })
        await expectTouchPressFeedback(action)
      })
    })
  })
}
