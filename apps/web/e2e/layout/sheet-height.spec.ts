import { openTodayListOptions } from './hydration-guard'
import { showTodayRows } from './today-rows'
import { setLayoutFixtureSession } from './profile-session'
import { expect, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import messages from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { test } from './upgrade-fixtures'

const VIEWPORT = { width: 412, height: 915 }
const MAX_PANEL_HEIGHT = VIEWPORT.height * 0.85
const SAFE_AREA_BOTTOM = 34

test.use({ appLocale: 'pt-BR', viewport: VIEWPORT })

/**
 * Headless Chromium reports no safe area, so a sheet that reserves nothing measures like one that does.
 * The override sets the document's `env()` values without `viewport-fit=cover` and survives each load.
 * https://github.com/chromium/chromium/blob/151.0.7922.34/third_party/blink/renderer/core/inspector/inspector_emulation_agent.cc#L68-L91
 */
async function overrideSafeAreaInsets(page: Page) {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: SAFE_AREA_BOTTOM } })
}

test.beforeEach(async ({ page }) => {
  await overrideSafeAreaInsets(page)
})

test('a menu sheet without actions keeps its last row above the safe area', async ({ page, context }) => {
  const habitsPage = createPaginatedSchema(habitScheduleItemSchema).parse({
    items: [habitScheduleItemSchema.parse(makeHabitScheduleItem({
      title: 'Beber água',
      dueDate: '2026-09-03',
      scheduledDates: ['2026-09-03'],
      children: [],
      hasSubHabits: false,
    }))],
    page: 1,
    pageSize: 200,
    totalCount: 1,
    totalPages: 1,
  })
  await setLayoutFixtureSession(context, [{ path: API.habits.list, body: habitsPage }])
  await page.goto('/?date=2026-09-03')
  await showTodayRows(page)
  await openTodayListOptions(page, messages.habits.listOptions)
  const panel = page.getByRole('dialog', { name: messages.habits.listOptions })
  await expect(panel).toBeVisible()
  await expect(panel.locator('[data-slot="sheet-actions"]')).toHaveCount(0)

  const measured = await panel.evaluate((element) => {
    const body = element.querySelector<HTMLElement>('[data-slot="sheet-body"]')!
    const items = body.querySelectorAll<HTMLElement>('[role="menuitem"]')
    const probe = document.createElement('div')
    probe.style.paddingBottom = 'env(safe-area-inset-bottom)'
    document.body.append(probe)
    const bottomInset = Number.parseFloat(getComputedStyle(probe).paddingBottom)
    probe.remove()
    return {
      panelHeight: element.getBoundingClientRect().height,
      panelPaddingBottom: Number.parseFloat(getComputedStyle(element).paddingBottom),
      itemCount: items.length,
      lastItemBottomGap: innerHeight - Array.from(items).at(-1)!.getBoundingClientRect().bottom,
      bottomInset,
    }
  })
  process.stdout.write(`list menu sheet: panel=${measured.panelHeight}px, last row clears the bottom by ${measured.lastItemBottomGap}px\n`)
  expect(measured.bottomInset).toBe(SAFE_AREA_BOTTOM)
  expect(measured.itemCount).toBeGreaterThan(0)
  expect(measured.panelHeight).toBeLessThan(MAX_PANEL_HEIGHT)
  expect(measured.panelPaddingBottom).toBe(SAFE_AREA_BOTTOM)
  expect(measured.lastItemBottomGap).toBeGreaterThanOrEqual(SAFE_AREA_BOTTOM)
})
