import { expect } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { hoverSettledComposerControl } from './composer-hover-state'
import { getShellConversationEntry } from './shell-conversation-entry'

for (const width of [412, 1280]) {
  for (const theme of ['dark', 'light'] as const) {
    test(`the offline composer actions keep their resting fill at ${width}px in ${theme}`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 915 })
      const profile = profileSchema.parse({ ...profileFixture, themePreference: theme })
      await setLayoutProfileSession(context, profile)
      await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
      await page.goto('/')
      await getShellConversationEntry(page, width, en).click()
      const composer = page.locator('[data-shell-conversation="overlay"] [data-composer-root]')
      await expect(composer).toBeVisible()
      expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(true)
      const actions = composer.getByRole('button', { name: en.shell.composer.actions, exact: true })
      await context.setOffline(true)
      await expect(composer).toHaveAttribute('data-state', 'offline')
      await expect(actions).toBeDisabled()
      await page.mouse.move(0, 0)
      await expect(actions).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await hoverSettledComposerControl(actions)
      await expect(actions).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    })
  }
}
