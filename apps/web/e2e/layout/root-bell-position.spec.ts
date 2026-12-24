import { expect, type Locator, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { routeProgressMonth } from './progress-month-fixture'
import { test } from './upgrade-fixtures'
import { readExpandedControlGeometry } from './expanded-control-geometry'

async function waitForRoot(page: Page, root: string) {
  if (root === '/calendar') {
    await expect(page.getByTestId('calendar-day-select-2026-09-04')).toBeVisible()
    await expect(page.getByTestId('calendar-grid').getByRole('progressbar')).toHaveCount(0)
  }
  await expect(page.locator('header.k-top').filter({ visible: true }).first()).toBeVisible()
  await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
}

async function measureBell(bell: Locator) {
  const target = await bell.evaluate(readExpandedControlGeometry)
  return bell.evaluate((element, { target }) => {
    const bounds = element.getBoundingClientRect()
    const row = element.closest('header.k-top')!
    const rowBounds = row.getBoundingClientRect()
    const column = element.closest('[data-shell-column]')!.getBoundingClientRect()
    const tools = Array.from(row.querySelectorAll<HTMLElement>('button, a')).filter((tool) => tool.getBoundingClientRect().width > 0)
    const last = tools.at(-1)!.getBoundingClientRect()
    return {
      centerY: bounds.top + bounds.height / 2,
      rowCenterY: rowBounds.top + rowBounds.height / 2,
      width: target.width,
      height: target.height,
      rowHeight: rowBounds.height,
      lastToolInset: column.right - last.right,
    }
  }, { target })
}

test.beforeEach(async ({ context }) => {
  await context.route(
    (url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth,
    (route) => route.fulfill({ json: calendarDotsMonth }),
  )
  await routeProgressMonth(context)
})

for (const locale of ['en', 'pt-BR'] as const) {
  for (const { width, mode } of [320, 412, 600, 840, 1100, 1352].flatMap((width) =>
    (['dark', 'light'] as const).map((mode) => ({ width, mode })),
  )) {
    test.describe(`root bell position in ${locale} at ${width}px in ${mode}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { themePreference: mode } })
      const words = locale === 'pt-BR' ? ptBR : en
      const themeActionLabel = mode === 'dark' ? words.settings.theme.switchToLight : words.settings.theme.switchToDark

      for (const content of width < 1024 ? ['short', 'long'] as const : ['short'] as const) {
        test(`aligns every root to Hoje with ${content} content and opens Avisos`, async ({ page }) => {
          await page.setViewportSize({ width, height: content === 'long' ? 480 : 1400 })
          let today: Awaited<ReturnType<typeof measureBell>> | undefined
          for (const root of ['/', '/calendar', '/progress', '/profile']) {
            await page.goto(root)
            await waitForRoot(page, root)
            const row = page.locator('header.k-top').filter({ visible: true }).first()
            const bell = page.getByRole('button', { name: new RegExp(`^${words.notifications.bell}`) }).filter({ visible: true })
            await expect(bell).toHaveCount(1)
            if (width >= 1024) await expectWideBell(page, row, root, words)
            else await expect(row.getByRole('button', { name: new RegExp(`^${words.notifications.bell}`) })).toBeVisible()
            await page.evaluate(() => document.fonts.ready)
            if (width < 1024) await expect(async () => {
              const geometry = await measureBell(bell)
              today ??= geometry
              expect(Math.abs(geometry.lastToolInset - today.lastToolInset), `${root} trailing edge`).toBeLessThanOrEqual(0.5)
              expect(Math.abs(geometry.rowHeight - today.rowHeight), `${root} top line height`).toBeLessThanOrEqual(0.5)
              expect(Math.abs(geometry.centerY - geometry.rowCenterY), `${root} vertical centre`).toBeLessThanOrEqual(1)
              expect(geometry.width).toBeGreaterThanOrEqual(44)
              expect(geometry.height).toBeGreaterThanOrEqual(44)
            }).toPass({ timeout: 5000 })
            if (width < 1024 && root === '/profile') await expect(row.getByRole('button', { name: themeActionLabel, exact: true })).toBeVisible()
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
            await bell.click()
            await expect(page).toHaveURL(/\/notifications$/)
            await expect(page.getByRole('heading', { name: new RegExp(`^(${words.notifications.title}|${words.notifications.empty})`) }).first()).toBeAttached()
          }
        })
      }
    })
  }
}

for (const locale of ['en', 'pt-BR'] as const) {
  for (const mode of ['dark', 'light'] as const) {
    test.describe(`root bell resizing in ${locale} and ${mode}`, () => {
      test.use({ appLocale: locale, viewport: { width: 1023, height: 915 }, layoutProfile: { themePreference: mode } })
      const words = locale === 'pt-BR' ? ptBR : en
      const themeActionLabel = mode === 'dark' ? words.settings.theme.switchToLight : words.settings.theme.switchToDark

      test('moves one bell across the sidebar breakpoint without duplicate frames', async ({ page }) => {
        for (const root of ['/', '/calendar', '/progress', '/profile']) {
          await page.setViewportSize({ width: 1023, height: 915 })
          await page.goto(root)
          await waitForRoot(page, root)
          await expect(page.locator('[data-shell-tab-bar]')).toBeVisible()
          const bells = page.getByRole('button', { name: new RegExp(`^${words.notifications.bell}`) }).filter({ visible: true })
          await expect(bells).toHaveCount(1)
          const samples = recordBellFrames(page, words.notifications.bell)
          for (const width of [1024, 1100, 1023, 840, 1024, 1023]) {
            await page.setViewportSize({ width, height: 915 })
            await expect(bells).toHaveCount(1)
            await expect(page.locator('[data-shell-sidebar]').getByRole('button', { name: new RegExp(`^${words.notifications.bell}`) })).toHaveCount(width >= 1024 ? 1 : 0)
            if (root === '/calendar') await expect(page.locator('header.k-top').filter({ visible: true }).first().getByRole('button', { name: words.calendar.options, exact: true })).toBeVisible()
          }
          await page.evaluate(() => document.dispatchEvent(new Event('bell-resize-end')))
          const counts = await samples
          expect(counts.length).toBeGreaterThan(0)
          expect(counts.every((count) => count <= 1), `${root} visible bells per frame: ${counts.join(',')}`).toBe(true)
        }
      })
    })
  }
}

async function recordBellFrames(page: Page, label: string) {
  return page.evaluate((bellLabel) => new Promise<number[]>((resolve) => {
    const counts: number[] = []
    let frame: number
    const sample = () => {
      counts.push(Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-label]')).filter((button) => {
        const bounds = button.getBoundingClientRect()
        return button.getAttribute('aria-label')!.startsWith(bellLabel)
          && bounds.width > 0 && bounds.height > 0 && getComputedStyle(button).visibility !== 'hidden'
      }).length)
      frame = requestAnimationFrame(sample)
    }
    sample()
    document.addEventListener('bell-resize-end', () => { cancelAnimationFrame(frame); resolve(counts) }, { once: true })
  }), label)
}

async function expectWideBell(page: Page, row: Locator, root: string, words: typeof en) {
  await expect(page.locator('[data-shell-sidebar]').getByRole('button', { name: new RegExp(`^${words.notifications.bell}`) })).toHaveCount(1)
  await expect(row.getByRole('button', { name: new RegExp(`^${words.notifications.bell}`) })).toHaveCount(0)
  if (root === '/calendar') await expect(row.getByRole('button', { name: words.calendar.options, exact: true })).toBeVisible()
}
