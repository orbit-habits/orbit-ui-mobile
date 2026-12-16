import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PROFILE_SUBMENUS } from '@orbit/shared/utils/profile-navigation'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectLabelsFit, markRequiredLabels, markUserText } from './label-fit-contract'
import { expectInteractionFill } from './label-interaction-fill'
import { countVisibleLines } from './title-word-geometry'
import { test } from './upgrade-fixtures'

const name = 'W'.repeat(60)
const email = `${'W'.repeat(48)}@example.com`
const accountRoute = PROFILE_SUBMENUS.find((submenu) => submenu.id === 'account')!.route

for (const width of [320, 360, 384, 412, 1024, 1100, 1352, 1440]) {
  for (const locale of ['pt-BR', 'en'] as const) {
    test.describe(`sidebar account text at ${width}px in ${locale}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 900 }, layoutProfile: { name, email } })

      test('keeps one growing account button, opens sign out and reaches Perfil through its row', async ({ page }) => {
        const words = locale === 'pt-BR' ? ptBR : en
        await page.goto(`${LAYOUT_ORIGIN}/profile`)
        const profileAccount = page.locator(`a[href="${accountRoute}"]`)
        await expect(profileAccount.getByText(name, { exact: true })).toBeVisible()
        await expect(profileAccount.getByText(email, { exact: true })).toBeVisible()
        const sidebar = page.locator('[data-shell-sidebar]')
        if (width < 1024) {
          await expect(sidebar).toBeHidden()
          await expect(page.locator('[data-shell-tab-bar]')).toBeVisible()
          return
        }

        await expect(sidebar).toBeVisible()
        for (const label of [words.nav.today, words.nav.calendar, words.nav.progress, words.nav.profile]) {
          await markRequiredLabels(sidebar.getByRole('link', { name: label, exact: true }))
        }
        const account = sidebar.locator('[data-shell-account]:not([data-loading])')
        await expect(account).toHaveCount(1)
        await expect(sidebar.getByRole('button', { name: `${name}, ${email}`, exact: true })).toHaveCount(1)
        await expect(account).not.toHaveAttribute('href')
        await expect(account).toHaveAttribute('aria-haspopup', 'menu')
        for (const value of [name, email]) {
          const field = account.getByText(value, { exact: true })
          await expect(field).toBeVisible()
          await expect(async () => {
            const geometry = await field.evaluate((element) => {
              const style = getComputedStyle(element)
              return { clamp: style.webkitLineClamp, clipped: element.scrollWidth > element.clientWidth,
                width: element.getBoundingClientRect().width, availableWidth: element.parentElement!.clientWidth }
            })
            const lines = await field.evaluate(countVisibleLines)
            expect(lines).toBe(1)
            expect(geometry.clamp).toBe('none')
            expect(geometry.clipped).toBe(true)
            expect(geometry.width).toBeCloseTo(geometry.availableWidth, 0)
          }).toPass({ timeout: 15_000 })
        }
        await markUserText(page, [name, email])
        await expectLabelsFit(page, sidebar, [name, email])
        await sidebar.getByRole('link', { name: words.nav.today, exact: true }).click()
        await expect(page).toHaveURL(`${LAYOUT_ORIGIN}/`)
        await account.click()
        await expect(page).toHaveURL(`${LAYOUT_ORIGIN}/`)
        const menu = page.getByRole('menu', { name: `${name}, ${email}`, exact: true })
        await expect(menu).toBeVisible()
        await expect(account).toHaveAttribute('aria-expanded', 'true')
        const header = menu.locator('[data-shell-account-menu-header]')
        await expect(header.getByText(name, { exact: true })).toBeVisible()
        await expect(header.getByText(email, { exact: true })).toBeVisible()
        await expect(menu.getByRole('link')).toHaveCount(0)
        await expect(menu.getByRole('menuitem')).toHaveCount(1)
        const signOut = menu.getByRole('menuitem', { name: words.profile.settingsRows.signOut, exact: true })
        await expect(signOut).toBeVisible()
        await markRequiredLabels(signOut)
        await expectLabelsFit(page, menu, [name, email])
        await page.keyboard.press('Escape')
        await expect(menu).toBeHidden()
        await expect(account).toBeFocused()
        await sidebar.getByRole('link', { name: words.nav.profile, exact: true }).click()
        await expect(page).toHaveURL(`${LAYOUT_ORIGIN}/profile`)
        await expect(profileAccount.getByText(name, { exact: true })).toBeVisible()
        await expect(profileAccount.getByText(email, { exact: true })).toBeVisible()
      })

      if (width >= 1024) {
        test.describe('account interaction fill', () => {
          test.use({ layoutProfile: { name: 'Ada', email: 'ada@example.com' } })

          test('paints the complete padded account target on hover and press', async ({ page }) => {
            await page.goto(`${LAYOUT_ORIGIN}/profile`)
            const account = page.locator('[data-shell-sidebar] [data-shell-account]:not([data-loading])')
            await expect(account.getByText('Ada', { exact: true })).toBeVisible()
            await expect(account.getByText('ada@example.com', { exact: true })).toBeVisible()
            await expectInteractionFill(account)
          })
        })
      }
    })
  }
}
