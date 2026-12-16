import { measureTextOverflow } from './text-overflow-geometry'
import { expect } from '@playwright/test'
import { test } from './layout-test'
import { measureOnboardingProStep } from './onboarding-pro-step-geometry'
import { API } from '@orbit/shared/api'
import { buildAccountScopedStorageKey, ONBOARDING_PRO_PENDING_KEY } from '@orbit/shared/utils'
import { profileSchema } from '@orbit/shared/types/profile'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { subscriptionPlansFixtures } from '../../test-support/hermetic/mock-api/fixtures/subscription-plans'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'

for (const [locale, messages] of [['en', en], ['pt-BR', ptBr]] as const) {
  for (const branch of ['trial', 'paywall'] as const) {
    for (const width of [412, 1280]) {
      test(`${locale} onboarding ${branch} geometry at ${width}`, async ({ page, context }) => {
        await page.setViewportSize({ width, height: 1800 })
        const profile = profileSchema.parse({ ...profileFixture, hasCompletedOnboarding: true, language: locale, isTrialActive: branch === 'trial', hasProAccess: branch === 'trial', plan: branch === 'trial' ? 'pro' : 'free', trialEndsAt: branch === 'trial' ? '2026-09-11T12:00:00Z' : '2026-09-01T12:00:00Z' })
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.subscription.plans, (route) => route.fulfill({ json: subscriptionPlansFixtures[locale === 'pt-BR' ? 'brl' : 'usd'] }))
        await page.addInitScript(({ key, language }) => {
          localStorage.setItem(key, '1')
          document.cookie = `i18n_locale=${language};path=/;samesite=strict`
        }, { key: buildAccountScopedStorageKey(ONBOARDING_PRO_PENDING_KEY, 'hermetic-perf-user'), language: locale })
        await page.goto('/')
        const step = page.locator(`[data-onboarding-step="${branch}"]`)
        await expect(step).toBeVisible()
        if (branch === 'paywall') {
          await expect(step.locator('[data-tier-reservation]')).toHaveCount(0)
          await expect(step.locator('[data-option-card]')).toHaveCount(2)
          for (const interval of ['yearly', 'monthly'] as const) {
            await expect(step.locator(`[data-option-card][data-tier="${interval}"]`)).toBeVisible()
          }
          const outcomes = step.getByRole('list', { name: messages.upgrade.included, exact: true })
          await expect(outcomes).toHaveCount(1)
          await expect(outcomes.getByRole('listitem')).toHaveCount(4)
          for (const key of ['astra', 'calendar', 'retrospective', 'noticing'] as const) {
            await expect(outcomes.getByText(messages.upgrade.outcomes[key], { exact: true })).toBeVisible()
          }
        }
        await page.evaluate(() => document.fonts.ready)
        const bounds = await step.boundingBox()
        expect(bounds).not.toBeNull()
        expect(bounds!.width).toBeLessThanOrEqual(width >= 1024 ? 560 : 440)
        const geometry = await step.evaluate(measureOnboardingProStep)
        expect(geometry.horizontalOffset).toBeLessThanOrEqual(1)
        expect(await step.evaluate(measureTextOverflow)).toEqual([])
        expect(geometry.wrappedActions).toEqual([])
        if (branch === 'trial') {
          await expect(page.locator('[data-onboarding-exit]').getByRole('button', { name: messages.onboarding.flow.done.seeDay, exact: true })).toHaveCount(1)
          await expect(step.locator('[data-tier-content]')).toHaveCount(0)
          expect(geometry.tiers).toEqual([])
        } else {
          await expect(step.getByRole('link', { name: messages.upgrade.convert.stayFree })).toBeVisible()
          await expect(step.locator('[data-tier-content]')).toHaveCount(0)
          expect(geometry.tiers).toEqual([])
        }
      })
    }
  }
  for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }]) {
    test(`${locale} onboarding trial keeps its exit above the tab bar at ${viewport.width}`, async ({ page, context }) => {
      await page.setViewportSize(viewport)
      const profile = profileSchema.parse({ ...profileFixture, hasCompletedOnboarding: true, language: locale, isTrialActive: true, hasProAccess: true, plan: 'pro', trialEndsAt: '2026-09-11T12:00:00Z' })
      await setLayoutProfileSession(context, profile)
      await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
      await page.addInitScript(({ key, language }) => {
        localStorage.setItem(key, '1')
        document.cookie = `i18n_locale=${language};path=/;samesite=strict`
      }, { key: buildAccountScopedStorageKey(ONBOARDING_PRO_PENDING_KEY, 'hermetic-perf-user'), language: locale })
      await page.goto('/')
      const exit = page.locator('[data-onboarding-exit]').getByRole('button', { name: messages.onboarding.flow.done.seeDay, exact: true })
      await expect(exit).toBeInViewport({ ratio: 1 })
      const tabBar = await page.getByRole('navigation', { name: messages.nav.mainNavigation }).last().boundingBox()
      const button = await exit.boundingBox()
      expect(button!.y + button!.height).toBeLessThanOrEqual(tabBar!.y)
      await exit.click({ trial: true })
    })
  }
}
