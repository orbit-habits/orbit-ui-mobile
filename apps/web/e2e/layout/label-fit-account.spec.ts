import { expect } from '@playwright/test'
import { PROFILE_SUBMENUS } from '@orbit/shared/utils/profile-navigation'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectLabelsFit, markUserText } from './label-fit-contract'
import { test } from './upgrade-fixtures'

const email = `${'longaddress'.repeat(12)}@example.com`
const accountRoute = PROFILE_SUBMENUS.find((submenu) => submenu.id === 'account')!.route

for (const width of [320, 1024, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    test.describe(`intact account email at ${width}px in ${locale}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 900 }, layoutProfile: { name: 'Ada', email } })

      test('keeps the long email inside the account row and ellipsizes it in the sidebar', async ({ page }) => {
        await page.goto(`${LAYOUT_ORIGIN}${accountRoute}`)
        const editor = page.locator('[data-slot="list-row"]').filter({ has: page.locator('[data-slot="list-row-description"]') }).first()
        await expect(editor.getByRole('button')).toHaveAccessibleName(new RegExp(email.replaceAll('.', '\\.')))
        const field = editor.locator('[data-slot="list-row-description"]')
        await expect(field).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        const inside = await field.evaluate((element) => {
          const box = element.getBoundingClientRect()
          const row = element.closest('[data-slot="list-row"]')!.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(element)
          return { field: [box.left, box.right], row: [row.left, row.right], innerWidth, scrollWidth: document.documentElement.scrollWidth,
            lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
            ellipsis: getComputedStyle(element).textOverflow, clipped: element.scrollWidth > element.clientWidth }
        })
        expect(inside.field[0]).toBeGreaterThanOrEqual(inside.row[0]!)
        expect(inside.field[1]).toBeLessThanOrEqual(inside.row[1]!)
        expect(inside.row[1]).toBeLessThanOrEqual(inside.innerWidth)
        expect(inside.scrollWidth).toBeLessThanOrEqual(inside.innerWidth)
        expect(inside.lines).toBe(1)
        expect(inside.ellipsis).toBe('ellipsis')
        expect(inside.clipped).toBe(true)
        if (width >= 1024) {
          const sidebarAccount = page.locator('[data-shell-sidebar] [data-shell-account]:not([data-loading])')
          await expect(sidebarAccount).toHaveAccessibleName(`Ada, ${email}`)
          const geometry = await sidebarAccount.locator('[data-shell-account-email]').evaluate((element) => {
            const style = getComputedStyle(element)
            const range = document.createRange()
            range.selectNodeContents(element)
            return { lines: new Set([...range.getClientRects()].map((rect) => rect.top)).size,
              ellipsis: style.textOverflow, clipped: element.scrollWidth > element.clientWidth }
          })
          expect(geometry.lines).toBe(1)
          expect(geometry.ellipsis).toBe('ellipsis')
          expect(geometry.clipped).toBe(true)
        }
        await markUserText(page, [email])
        await expectLabelsFit(page, page, [email])
      })
    })
  }
}
