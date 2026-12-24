import { settleAnimations } from '@/e2e/layout/settle-animations'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Page } from 'playwright-core'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { resolveWebThemeVariables } from '@/lib/theme-dom'

vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC', aiMessagesLimit: 5, aiMessagesUsed: 0 }, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-onboarding-suggestion', () => ({ useOnboardingSuggestion: () => ({ available: false, mutateAsync: vi.fn(), verification: null, cancel: vi.fn() }) }))
vi.mock('@/hooks/use-push-notification-preferences', () => ({ usePushNotificationPreferences: () => ({ supported: true, permission: 'default' }), subscribeToPushNotifications: vi.fn(), requestWebPushPermission: vi.fn() }))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))

import { OnboardingActionsProvider, type OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const LOCALES = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const
const VIEWPORTS = [{ width: 360, height: 640 }, { width: 1280, height: 800 }] as const
const SAFE_TOP = 48
const actions = { createHabit: vi.fn(), updateHabit: vi.fn(), createHabitsBulk: vi.fn(), logHabit: vi.fn(), createGoal: vi.fn(), setWeekStartDay: vi.fn(), deferPushRegistration: vi.fn(), recordCompletion: vi.fn(), finishOnboarding: vi.fn() } satisfies OnboardingActions


async function firstScreen(locale: string, messages: typeof en): Promise<string> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }))
  useOnboardingDraftStore.setState({ introSeen: false })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <OnboardingActionsProvider actions={actions} isLive={false}><OnboardingFlow /></OnboardingActionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  )
  const markup = document.querySelector('[data-onboarding-popup]')!.outerHTML
  cleanup()
  vi.unstubAllGlobals()
  return markup
}

describe('guided onboarding on a screen with a notch', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (pending) => { launch = pending; browser = await pending })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  }, 30_000)
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it.each(LOCALES.flatMap(({ locale, messages }) => VIEWPORTS.map((viewport) => ({ locale, messages, ...viewport }))))('keeps every control and word under the safe area at the top, in $locale at $width by $height', async ({ locale, messages, width, height }) => {
    const markup = await firstScreen(locale, messages)
    const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    try {
      await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens};--safe-top:${SAFE_TOP}px}body{margin:0;background:var(--bg)}</style>${markup}`)
      await loadAppFonts(page)
      await page.locator('[data-onboarding-flow]').evaluate(settleAnimations)
      const tops = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-onboarding-flow] :is(button, a[href], input, h1, p)')].flatMap((node) => {
        const box = node.getBoundingClientRect()
        return box.width > 0 && box.height > 0 ? [{ name: node.getAttribute('aria-label') ?? (node.textContent.trim().slice(0, 30) || node.tagName), top: box.top }] : []
      }))
      expect(tops.length, 'the first screen has controls and words').toBeGreaterThan(2)
      for (const { name, top } of tops) expect(top, `${name} stands under the notch`).toBeGreaterThanOrEqual(SAFE_TOP)
    } finally { await page.close() }
  }, 60_000)
})
