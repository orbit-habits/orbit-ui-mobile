import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'
import { expectInteractionFill } from './label-interaction-fill'
import { inspectFocusedRing, readOutlineVisibility } from './focus-indicators'
import { getShellConversationEntry } from './shell-conversation-entry'
import { onLiveNode } from './on-live-node'

for (const [locale, words] of [['pt-BR', ptBR], ['en', en]] as const) {
  for (const width of [1100, 1352, 1440]) {
    test.describe(`sidebar conversation row in ${locale} at ${width}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { aiMessagesUsed: 0 } })
      test('shares destination geometry and opens, closes and navigates with focus', async ({ page }) => {
        await page.goto('/')
        const sidebar = page.locator('[data-shell-sidebar]')
        const row = getShellConversationEntry(page, width, words)
        const today = sidebar.getByRole('link', { name: words.nav.today, exact: true })
        const calendar = sidebar.getByRole('link', { name: words.nav.calendar, exact: true })
        await expect(row).toBeVisible()
        await expect(sidebar.locator('[data-shell-conversation-entry]')).toHaveAccessibleName(words.shell.conversationEntry.open)
        const label = row.locator('[translate="no"]')
        await expect(label).toHaveText('Orbit')
        await page.evaluate(() => document.fonts.ready)
        const aiBox = (await row.boundingBox())!
        const todayBox = (await today.boundingBox())!
        expect(aiBox.x).toBe(todayBox.x)
        expect(aiBox.height).toBeGreaterThanOrEqual(44)
        expect(aiBox.y + aiBox.height).toBeLessThanOrEqual(todayBox.y)
        const labelBox = (await label.boundingBox())!
        expect(labelBox.width).toBeGreaterThan(1)
        expect(labelBox.x).toBeGreaterThanOrEqual(aiBox.x)
        expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(aiBox.x + aiBox.width)
        const markGeometry = await row.locator('svg, canvas, img').first().evaluate(element => {
          const mark = element.getBoundingClientRect()
          const row = element.closest('button')!.getBoundingClientRect()
          return { left: mark.left, right: mark.right, rowLeft: row.left, rowRight: row.right,
            centerOffset: Math.abs(mark.top + mark.height / 2 - row.top - row.height / 2) }
        })
        expect(markGeometry.left).toBeGreaterThanOrEqual(markGeometry.rowLeft)
        expect(markGeometry.right).toBeLessThanOrEqual(markGeometry.rowRight)
        expect(markGeometry.centerOffset).toBeLessThanOrEqual(1)
        await page.keyboard.press('Tab')
        await row.focus()
        const outline = await readOutlineVisibility(row)
        expect(outline.visible).toBe(true)
        expect(outline.clippedBy).toEqual([])
        expect((await inspectFocusedRing(page))?.indicators).toHaveLength(1)
        const neutral = await onLiveNode(calendar, () => calendar.evaluate(element => getComputedStyle(element).color))
        await page.keyboard.press('Enter')
        const conversation = page.locator('[data-shell-conversation]')
        await expect(conversation.locator('[data-composer-input]')).toBeFocused()
        await expect(row).toHaveAttribute('aria-expanded', 'true')
        await expect(today).toHaveAttribute('aria-current', 'page')
        await expect(today).toHaveCSS('color', neutral)
        await page.keyboard.press('Escape')
        await expect(conversation).toHaveCount(0)
        await expect(row).toBeFocused()
        await expect(row).toHaveAttribute('aria-expanded', 'false')
        const toggle = sidebar.locator('[data-shell-sidebar-toggle]')
        await toggle.click()
        await expect(sidebar).toHaveAttribute('data-collapsed', 'true')
        await expect(row).toHaveAccessibleName(words.shell.conversationEntry.open)
        await expect(row).toHaveAttribute('title', words.shell.conversationEntry.open)
        await expect(row.locator('[translate="no"]')).toHaveCount(0)
        await toggle.click()
        await expect(sidebar).not.toHaveAttribute('data-collapsed')
        await expect(row.locator('[translate="no"]')).toBeVisible()
        await row.click()
        await calendar.click()
        await expect(conversation).toHaveCount(0)
        await expect(page).toHaveURL(/\/calendar/)
        await expect(page.locator('[data-shell-scroller]')).toBeVisible()
      })
    })
  }
  for (const width of [600, 412]) {
    test.describe(`compact sidebar in ${locale} at ${width}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 } })
      test('has no sidebar conversation row', async ({ page }) => {
        await page.goto('/')
        await expect(page.locator('[data-shell-conversation-entry]').filter({ visible: true })).toHaveCount(0)
      })
    })
  }
}
