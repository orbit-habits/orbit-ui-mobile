import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'

for (const locale of ['en', 'pt-BR'] as const) {
  const words = locale === 'en' ? en : ptBR
  for (const width of [412, 1023, 1024, 1100, 1352]) {
    for (const destination of ['today', 'calendar', 'progress', 'profile'] as const) {
      test.describe(`${destination} shell first paint at ${width}px in ${locale}`, () => {
        test.use({ appLocale: locale, viewport: { width, height: 915 }, guidedFlows: true })

        test('keeps responsive chrome and sidebar positions through hydration', async ({ page }) => {
          let releaseScripts = () => {}
          const scriptsReleased = new Promise<void>((resolve) => { releaseScripts = resolve })
          await page.route(/\/_next\/static\/.*\.js(?:\?|$)/, async (route) => {
            await scriptsReleased
            await route.continue()
          })
          const sidebar = page.locator('[data-shell-sidebar]')
          const composer = page.locator('[data-shell-pinned-slot] [data-composer-root]')
          const header = destination === 'today' ? '[data-today-header-actions]'
            : destination === 'calendar' ? '[data-testid="calendar-shell-header"]' : '[data-root-notification-header]'
          const headerBell = page.locator(header).getByRole('button', { name: words.notifications.bell, exact: true })
          const sidebarBell = sidebar.getByRole('button', { name: words.notifications.bell, exact: true })
          const measure = () => page.evaluate(() => {
            const tops = (selector: string) => Array.from(document.querySelectorAll(selector), (element) => element.getBoundingClientRect().top)
            return {
              destinations: tops('[data-shell-sidebar] nav > :not([data-shell-astra-row])'),
              astra: Array.from(document.querySelectorAll('[data-shell-astra-row]'))
                .filter((element) => element.getClientRects().length > 0)
                .map((element) => element.getBoundingClientRect().top),
              account: tops('[data-shell-account]'),
              tabs: tops('[data-shell-tab-bar]'),
              composer: Array.from(document.querySelectorAll('[data-shell-pinned-slot] [data-composer-root]'))
                .filter((element) => element.getClientRects().length > 0)
                .map((element) => element.getBoundingClientRect().top),
            }
          })
          const assertChrome = async (hydrated: boolean) => {
            await expect(sidebar.locator('[data-shell-astra-row]')).toHaveCount(width >= 1024 || !hydrated ? 1 : 0)
            if (width >= 1024) {
              await expect(sidebar).toBeVisible()
              await expect(sidebar.locator('[data-shell-astra-row]')).toBeVisible()
              await expect(sidebarBell).toBeVisible()
              await expect(headerBell).toBeHidden()
              await expect(composer).toBeHidden()
              if (hydrated) await expect(composer).toHaveCount(0)
              await expect(page.locator('[data-shell-bottom]')).toHaveCSS('height', '0px')
              await expect(page.locator('[data-astra-button]')).toBeHidden()
              if (hydrated) await expect(page.locator('[data-astra-button]')).toHaveCount(0)
            } else {
              await expect(sidebar).toBeHidden()
              await expect(sidebarBell).toBeHidden()
              await expect(headerBell).toBeVisible()
              await expect(page.locator('[data-shell-tab-bar]')).toBeVisible()
              await expect(composer).toHaveCount(0)
              if (destination === 'today') await expect(page.locator('[data-astra-button]')).toBeVisible()
            }
          }
          try {
            await page.goto(destination === 'today' ? '/' : `/${destination}`, { waitUntil: 'commit' })
            await expect(page.locator('[data-shell-column]')).toBeVisible()
            await page.evaluate(() => document.fonts.ready)
            await assertChrome(false)
            const first = await measure()
            expect(first.destinations).toHaveLength(4)
            expect(first.astra).toHaveLength(width >= 1024 ? 1 : 0)
            expect(first.account).toHaveLength(1)
            releaseScripts()
            await page.waitForLoadState('load')
            if (destination === 'today' || destination === 'calendar') {
              await expect(page.locator(`[data-shell-header] ${header}`)).toBeVisible()
            } else {
              const palette = page.getByRole('dialog', { name: words.command.title, exact: true })
              await expect(async () => {
                if (!await palette.isVisible()) await page.keyboard.press('Control+k')
                await expect(palette).toBeVisible({ timeout: 1000 })
              }).toPass({ timeout: 10_000 })
              await page.keyboard.press('Escape')
              await expect(palette).toBeHidden()
            }
            await page.evaluate(() => document.fonts.ready)
            await assertChrome(true)
            await expect.poll(measure).toEqual(first)
          } finally {
            releaseScripts()
          }
        })
      })
    }
  }
}

for (const locale of ['en', 'pt-BR'] as const) {
  const words = locale === 'en' ? en : ptBR
  for (const width of [412, 1000]) {
    test.describe(`Hoje Astra draft across the wide breakpoint from ${width}px in ${locale}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, guidedFlows: true })
      test('retains the layer draft while Hoje has no composer', async ({ page }) => {
        await page.goto('/?astra=open')
        const conversation = page.locator('[data-shell-conversation]')
        await expect(conversation).toBeVisible()
        await conversation.locator('[data-composer-input]').fill('Retained draft')
        await conversation.getByRole('button', { name: words.common.closeConversation, exact: true }).click()
        await expect(page.locator('[data-composer-root]')).toHaveCount(0)
        await page.setViewportSize({ width: 1100, height: 915 })
        await expect(page.locator('[data-shell-astra-row]')).toBeVisible()
        await expect(page.locator('[data-astra-button]')).toHaveCount(0)
        await page.locator('[data-shell-astra-row]').click()
        await expect(conversation.locator('[data-composer-input]')).toHaveValue('Retained draft')
        await page.setViewportSize({ width, height: 915 })
        await expect(conversation.locator('[data-composer-input]')).toHaveValue('Retained draft')
      })
    })
  }
}
