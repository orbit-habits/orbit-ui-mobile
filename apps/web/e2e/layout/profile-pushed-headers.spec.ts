import { setLayoutFixtureSession } from './profile-session'
import { expect, type Page } from '@playwright/test'
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { test } from './upgrade-fixtures'

const WIDE = 1024

function shownRows(page: Page) {
  return page.locator('[data-testid="profile-settings-groups"]:visible')
}

async function openProfile(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'default' })
  })
  await page.goto('/profile')
  await expect(shownRows(page)).toBeVisible()
  await page.evaluate(() => { document.documentElement.dataset.navigationSession = 'profile' })
}

async function assertPushedPage(page: Page, heading: string, backLabel: string, width: number, rowLabel: string) {
  await page.waitForTimeout(500)
  await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toHaveCount(1)
  await expect(page.locator('h1:visible')).toHaveCount(1)
  await expect(page.locator('html')).toHaveAttribute('data-navigation-session', 'profile')
  const back = page.getByRole('button', { name: backLabel, exact: true })
  if (width >= WIDE) {
    await expect(back).toBeHidden()
    await expect(shownRows(page).getByRole('link', { name: rowLabel, exact: true }).first()).toBeVisible()
    return
  }
  await expect(back).toBeVisible()
  const bounds = await back.evaluate((element) => {
    const rectangle = element.getBoundingClientRect()
    return {
      width: rectangle.width,
      height: rectangle.height,
      insideViewport: rectangle.left >= 0 && rectangle.top >= 0
        && rectangle.right <= innerWidth && rectangle.bottom <= innerHeight,
    }
  })
  expect(bounds.width).toBeGreaterThanOrEqual(44)
  expect(bounds.height).toBeGreaterThanOrEqual(44)
  expect(bounds.insideViewport).toBe(true)
  await back.click()
  await expect(page).toHaveURL(/\/profile$/)
  await expect(shownRows(page)).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-navigation-session', 'profile')
}

const plain = (text: string) => text.replace('|', ' ')

for (const width of [320, 412, 600, 1280, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const messages = locale === 'en' ? en : ptBR
    test.describe(`Profile pushed headers at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: locale })

      if (width === 412) {
        test('top-level entries fit the phone viewport', async ({ page }) => {
          await openProfile(page)
          const bounds = await shownRows(page).evaluate((element) => {
            const rectangle = element.getBoundingClientRect()
            return { left: rectangle.left, right: rectangle.right, bottom: rectangle.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight }
          })
          expect(bounds.left).toBeGreaterThanOrEqual(0)
          expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth)
          expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight + 1)
        })
      }

      for (const [path, label, heading, title, backLabel] of [
        ['/about', messages.profile.aboutRow, messages.common.appName, messages.about.title, messages.common.backToProfile],
        ['/profile/account', messages.profile.submenus.account, messages.profile.submenus.account, messages.profile.submenus.account, messages.common.backToProfile],
        ['/profile/preferences', messages.profile.submenus.preferences, messages.profile.submenus.preferences, messages.profile.submenus.preferences, messages.common.backToProfile],
        ['/profile/ai', messages.profile.groups.astra, messages.profile.groups.astra, messages.profile.groups.astra, messages.common.backToProfile],
        ['/profile/notifications', messages.profile.groups.notifications, plain(messages.profile.notify.title), messages.profile.groups.notifications, messages.common.backToProfile],
      ] as const) {
        test(`${path} retains its top line after client navigation`, async ({ page }) => {
          await openProfile(page)
          await shownRows(page).locator(`a[href="${path}"]`).first().click()
          await expect(page).toHaveURL(new RegExp(`${path}$`))
          if (path.startsWith('/profile/')) {
            await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeFocused()
            await expect(page).toHaveTitle(`${title} · Orbit`)
          }
          await assertPushedPage(page, heading, backLabel, width, label)
        })
      }

      test('/support opens as a flow screen over the page that closes back to the profile', async ({ page }) => {
        await openProfile(page)
        await shownRows(page).getByRole('link', { name: messages.profile.support.rowTitle, exact: true }).click()
        await expect(page).toHaveURL(/\/support$/)
        const flow = page.getByRole('region', { name: messages.profile.support.title, exact: true })
        await expect(flow.getByRole('radiogroup', { name: messages.profile.support.subject, exact: true })).toBeVisible()
        await expect(page.locator('html')).toHaveAttribute('data-navigation-session', 'profile')
        await flow.getByRole('button', { name: messages.common.back, exact: true }).click()
        await expect(page).toHaveURL(/\/profile$/)
        await expect(shownRows(page)).toBeVisible()
        await expect(page.locator('html')).toHaveAttribute('data-navigation-session', 'profile')
      })

      test('notification inbox retains its header after a client push', async ({ page }) => {
        await openProfile(page)
        await page.evaluate(() => {
          const runtime = window as unknown as { next: { router: AppRouterInstance } }
          runtime.next.router.push('/notifications')
        })
        await expect(page).toHaveURL(/\/notifications$/)
        await expect(page.locator('header.k-top')).toBeVisible()
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
        await expect(page.locator('html')).toHaveAttribute('data-navigation-session', 'profile')
      })

      test('API keys live in the AI settings sub-screen, and the locked page stands over the bar', async ({ page }) => {
        await openProfile(page)
        await shownRows(page).locator('a[href="/profile/ai"]').first().click()
        await page.getByRole('button', { name: /API/i }).first().click()
        const lock = page.getByRole('dialog', { name: messages.orbitMcp.apiKeys, exact: true })
        await expect(lock.getByRole('heading', { level: 1, name: plain(messages.profile.keys.lockTitle) })).toBeVisible()
        await expect(lock.getByRole('button', { name: messages.profile.apiKeys.unlock, exact: true })).toBeVisible()
        const box = await lock.boundingBox()
        expect(box).toMatchObject({ x: 0, y: 0, width, height: 915 })
        await expect(page).toHaveURL(/\/profile\/ai$/)
        await lock.getByRole('button', { name: messages.common.back, exact: true }).click()
        await expect(lock).toBeHidden()
        await expect(page).toHaveURL(/\/profile\/ai$/)
      })

      test.describe('paid subscription', () => {
        test.use({ subscriptionState: 'stripe' })
        test('management retains its header after client navigation', async ({ page, context }) => {
          const profile = profileSchema.parse({
            ...profileFixture,
            language: locale,
            plan: 'pro',
            hasProAccess: true,
            subscriptionSource: 'stripe',
            subscriptionInterval: 'yearly',
          })
          await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
          await openProfile(page)
          await page.getByRole('link', { name: new RegExp(`${messages.profile.allowance.manageSubscription}$`) }).click()
          await expect(page).toHaveURL(/\/upgrade\?from=%2Fprofile$/)
          await expect(page.locator('[data-upgrade-screen]')).toBeVisible()
          await page.getByRole('button', { name: messages.common.backToProfile, exact: true }).click()
          await expect(page).toHaveURL(/\/profile$/)
        })
      })
    })
  }
}
