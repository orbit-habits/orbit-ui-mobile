import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider, createTranslator } from 'next-intl'
import { createLoginScreenFixture, type AuthScreenState } from '@orbit/shared/__tests__/auth-screen-fixtures'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { settleAnimations } from '@/e2e/layout/settle-animations'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { AuthCallbackContent } from '@/app/(auth)/auth-callback/auth-callback-content'
import { LoginContent, type LoginCallback } from '@/app/(auth)/login/login-content'
import { AuthPageFrame } from '@/components/auth/auth-page-frame'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { expectScreenRules, measureScreenRules } from '@/__tests__/support/screen-rules'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { compileAppStylesheet, stubViewportMedia } from '@/__tests__/support/flow-layout'

const mocks = vi.hoisted(() => ({ flow: {} as Record<string, unknown> }))
vi.mock('@/app/(auth)/login/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn(), captureGuidedFlowCompleted: vi.fn() }))
vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(String(globalThis.location.search)) }))

const STATES = ['email', 'from onboarding', 'offline', 'code', 'code wrong', 'code expired', 'locked out', 'resend ready', 'account back'] as const satisfies readonly AuthScreenState[]
const VIEWPORTS = [{ width: 360, height: 640 }, { width: 1280, height: 800 }] as const
const LOCALES = ['en', 'pt-BR'] as const
const messagesOf = (locale: 'en' | 'pt-BR') => (locale === 'en' ? en : ptBR)

function captureState(state: AuthScreenState, locale: 'en' | 'pt-BR', width: number, overrides: Record<string, unknown> = {}, callback?: LoginCallback, apple = true): string {
  stubViewportMedia(width)
  vi.stubEnv('NEXT_PUBLIC_APPLE_CLIENT_ID', apple ? 'org.useorbit.web' : '')
  const action = vi.fn()
  mocks.flow = { ...createLoginScreenFixture(state, locale), ...overrides, t: createTranslator({ locale, messages: messagesOf(locale) }),
    setEmail: action, sendCode: action, refuseEmptyEmail: action, verifyCode: action, resendCode: action, backToEmail: action,
    signInWithGoogle: action, signInWithApple: action, onCodeChange: action, continueAccount: action }
  const view = render(<NextIntlClientProvider locale={locale} messages={messagesOf(locale)} timeZone="UTC"><AuthPageFrame><LoginContent callback={callback} /></AuthPageFrame></NextIntlClientProvider>)
  const markup = view.container.innerHTML
  view.unmount()
  return markup
}

describe('sign-in screens in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => { stylesheet = await compileAppStylesheet() }, 30_000)
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function measure(markup: string, width: number, height: number) {
    const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    try {
      await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens}}body{margin:0;background:var(--bg)}#frame{display:flex;flex-direction:column;width:${width}px;height:${height}px}</style><div id="frame">${markup}</div>`)
      await loadAppFonts(page)
      await page.locator('#frame').evaluate(settleAnimations)
      return await measureScreenRules(page)
    } finally { await page.close() }
  }

  it.each(VIEWPORTS.flatMap((viewport) => LOCALES.map((locale) => ({ ...viewport, locale }))))('keeps every control of each sign-in step visible, 44 px high, inside the margin and off the others at $width by $height in $locale', async ({ width, height, locale }) => {
    for (const state of STATES) {
      const result = await measure(captureState(state, locale, width), width, height)
      if (state === 'locked out') expect(result.overlaps).toEqual([])
      else expectScreenRules(state, result)
    }
  }, 120_000)

  it.each(VIEWPORTS.flatMap((viewport) => LOCALES.map((locale) => ({ ...viewport, locale }))))('draws the Google and Apple buttons with one name line, one width and one height at $width by $height in $locale', async ({ width, height, locale }) => {
    const result = await measure(captureState('email', locale, width), width, height)
    const providers = result.boxes.filter((box) => /Google|Apple/.test(box.name))
    expect(providers.map((box) => box.name.replace(/\s+/g, ' ').match(/Google|Apple/)![0]).sort((first, second) => first.localeCompare(second))).toEqual(['Apple', 'Google'])
    for (const box of providers) expect(box.lines, box.name).toBe(1)
    expect(new Set(providers.map((box) => Math.round(box.width))).size, 'provider widths').toBe(1)
    expect(new Set(providers.map((box) => Math.round(box.height))).size, 'provider heights').toBe(1)
  }, 60_000)

  it.each(VIEWPORTS.flatMap((viewport) => LOCALES.map((locale) => ({ ...viewport, locale }))))('draws only the Google button, full width of the column and 44 px high, when Apple is not set up at $width by $height in $locale', async ({ width, height, locale }) => {
    const result = await measure(captureState('email', locale, width, {}, undefined, false), width, height)
    const providers = result.boxes.filter((box) => /Google|Apple/.test(box.name))
    expect(providers.map((box) => box.name.match(/Google|Apple/)![0])).toEqual(['Google'])
    expectScreenRules('google only', result)
  }, 60_000)

  it.each(VIEWPORTS.flatMap((viewport) => LOCALES.flatMap((locale) => (['google', 'apple'] as const).map((provider) => ({ ...viewport, locale, provider })))))('keeps the failed $provider callback state inside the window at $width by $height in $locale', async ({ width, height, locale, provider }) => {
    const markup = captureState('email', locale, width, {}, { state: 'failed', provider, onContinue: vi.fn() })
    expect(markup).toContain('data-callback-failure=""')
    expectScreenRules(`failed ${provider}`, await measure(markup, width, height))
  }, 60_000)

  it.each(VIEWPORTS.flatMap((viewport) => LOCALES.map((locale) => ({ ...viewport, locale }))))('keeps the Android handoff action inside the window at $width by $height in $locale', async ({ width, height, locale }) => {
    stubViewportMedia(width)
    vi.stubEnv('NEXT_PUBLIC_PLAY_PACKAGE_NAME', 'org.useorbit.app')
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/130.0' })
    vi.stubGlobal('location', { protocol: 'https:', host: 'app.useorbit.org', search: '?code=mobile-code&state=mobile-state', hash: '', assign: vi.fn() })
    const view = render(<NextIntlClientProvider locale={locale} messages={messagesOf(locale)} timeZone="UTC"><AuthPageFrame><AuthCallbackContent pendingWebStates={{ apple: null, google: null }} /></AuthPageFrame></NextIntlClientProvider>)
    await view.findByRole('link', { name: messagesOf(locale).auth.openInOrbit })
    const markup = view.container.innerHTML
    view.unmount()
    expectScreenRules('handoff', await measure(markup, width, height))
  }, 60_000)

  it.each(VIEWPORTS.flatMap((viewport) => LOCALES.map((locale) => ({ ...viewport, locale }))))('wraps a long address of the code step inside the column at $width by $height in $locale', async ({ width, height, locale }) => {
    const markup = captureState('code', locale, width, { email: 'maria.fernanda.albuquerque.santos@contabilidade-exemplo.com.br' })
    expect((await measure(markup, width, height)).pageOverflowX).toBeLessThanOrEqual(0)
  }, 60_000)
})
