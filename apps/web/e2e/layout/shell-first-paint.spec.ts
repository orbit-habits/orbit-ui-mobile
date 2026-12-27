import { expect } from '@playwright/test'
import { test } from './layout-test'

test.describe('Hoje shell before hydration', () => {
  test.use({ javaScriptEnabled: false })

  for (const [width, shell] of [[1352, 'wide'], [412, 'compact']] as const) {
    test.describe(`${width}px`, () => {
      test.use({ viewport: { width, height: 915 } })

      test(`shows the ${shell} navigation on the first paint`, async ({ page }) => {
        await page.goto('/')

        const sidebar = page.locator('[data-shell-sidebar]')
        const tabBar = page.locator('[data-shell-tab-bar]')
        const create = page.locator('.k-plus')
        if (shell === 'wide') {
          await expect(sidebar).toBeVisible()
          await expect(tabBar).toBeHidden()
          await expect(create).toBeHidden()
          await expect(sidebar.locator('[data-shell-conversation-entry]')).toBeVisible()
        } else {
          await expect(sidebar).toBeHidden()
          await expect(tabBar).toBeVisible()
          await expect(create).toBeVisible()
          const [button, tabs] = await Promise.all([create.boundingBox(), tabBar.boundingBox()])
          expect(button!.y).toBeGreaterThanOrEqual(tabs!.y)
          expect(button!.y + button!.height).toBeLessThanOrEqual(tabs!.y + tabs!.height)
        }
        await expect(page.locator('[data-shell-pinned-slot]')).toHaveCount(0)
      })
    })
  }
})
