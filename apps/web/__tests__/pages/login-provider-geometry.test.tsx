import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider, createTranslator } from 'next-intl'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { authLocales, createLoginScreenFixture } from '@orbit/shared/__tests__/auth-screen-fixtures'
import { SIGN_IN_TITLE_SIZE } from '@orbit/shared/theme'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { AuthPageFrame } from '@/components/auth/auth-page-frame'
import { LoginContent } from '@/app/(auth)/login/login-content'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<object>(),
  useRouter: () => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}))

const mocks = vi.hoisted(() => ({ flow: {} as Record<string, unknown> }))
vi.mock('@/app/(auth)/login/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
vi.mock('motion/react-m', async () => {
  const actual = await import('motion/react')
  return actual.m
})
vi.mock('motion/react', async () => {
  const React = await import('react')
  return { useReducedMotion: () => true,
    domMin: {},
    LazyMotion: ({ children }: { children: React.ReactNode }) => children,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    m: { div: ({ children }: { children: React.ReactNode }) => React.createElement('div', {}, children) } }
})

const cases = [320, 1280].flatMap(width => authLocales.flatMap(locale =>
  [false, true].flatMap(apple => (['email', 'google', 'offline'] as const).map(state => ({ width, locale, apple, state }))),
))

describe('Login provider geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('fills and stacks providers at $width in $locale, Apple $apple, $state', async ({ width, locale, apple, state }) => {
    vi.stubEnv('NEXT_PUBLIC_APPLE_CLIENT_ID', apple ? 'test-client' : '')
    mocks.flow = { ...createLoginScreenFixture(state, locale),
      t: createTranslator({ locale, messages: locale === 'en' ? en : ptBR }) }
    const { container } = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><AuthPageFrame><LoginContent /></AuthPageFrame></NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const providers = await page.getByRole('button').evaluateAll(buttons => buttons.flatMap(button => {
        if (!button.querySelector('svg[data-asset="apple-sign-in-logo"], svg[data-asset="google-mark"]')) return []
        const bounds = button.getBoundingClientRect()
        return [{ left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, width: bounds.width }]
      }))
      const column = Math.min(290, width - 44)
      expect(providers).toHaveLength(apple ? 2 : 1)
      let previousBottom = Number.NEGATIVE_INFINITY
      for (const provider of providers) {
        expect(provider.width).toBeCloseTo(column, 0)
        expect(provider.left).toBeCloseTo(providers[0]!.left, 1)
        expect(provider.right).toBeCloseTo(providers[0]!.right, 1)
        expect(provider.top).toBeGreaterThan(previousBottom)
        previousBottom = provider.bottom
      }
    } finally { await page.close() }
  })

  const doors = [{ width: 360, height: 640 }, { width: 412, height: 915 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }].flatMap(size =>
    authLocales.map(locale => ({ ...size, locale })))

  it.each(doors)('stands Apple and Google at one size, and every door inside the margins and of 44 or more, at $width in $locale', async ({ width, height, locale }) => {
    vi.stubEnv('NEXT_PUBLIC_APPLE_CLIENT_ID', 'test-client')
    mocks.flow = { ...createLoginScreenFixture('email', locale), t: createTranslator({ locale, messages: locale === 'en' ? en : ptBR }) }
    const { container } = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC"><AuthPageFrame><LoginContent /></AuthPageFrame></NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height } })
    try {
      await page.setContent(`<style>${stylesheet}:root{--safe-top:48px}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const read = await page.evaluate(() => {
        const box = (button: Element) => { const b = button.getBoundingClientRect(); const title = [...button.querySelectorAll('span')].find((span) => !span.querySelector('svg') && span.textContent === button.textContent); const range = document.createRange(); range.selectNodeContents(title ?? button); return { text: button.textContent, font: getComputedStyle(button).fontSize, lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size, left: b.left, right: b.right, width: b.width, height: b.height, top: b.top, bottom: b.bottom } }
        const all = [...document.querySelectorAll('button')]
        const apple = all.find(button => button.querySelector('svg[data-asset="apple-sign-in-logo"]'))
        const google = all.find(button => button.querySelector('svg[data-asset="google-mark"]'))
        const email = document.querySelector('#login-email-form button[type="submit"], button[form="login-email-form"]')
        const top = document.querySelector('[data-login] > *')
        return { apple: apple && box(apple), google: google && box(google), email: email && box(email), first: top && box(top), viewport: innerWidth }
      })
      const rows = [read.email, read.apple, read.google]
      for (const row of rows) expect(row, JSON.stringify(read)).toBeTruthy()
      for (const provider of [read.apple!, read.google!]) {
        expect(provider.lines, `${provider.text} stays on one line in its column`).toBe(1)
        expect(provider.font, `${provider.text} holds the letter size of the drawing`).toBe(`${SIGN_IN_TITLE_SIZE}px`)
      }
      expect(read.google!.width).toBeCloseTo(read.apple!.width, 0)
      expect(read.google!.height).toBeCloseTo(read.apple!.height, 0)
      expect(read.google!.left).toBeCloseTo(read.apple!.left, 0)
      for (const row of rows as NonNullable<(typeof rows)[number]>[]) {
        expect(row.height).toBeGreaterThan(43.9)
        expect(row.left).toBeGreaterThanOrEqual(16)
        expect(row.right).toBeLessThanOrEqual(read.viewport - 16)
      }
      expect(read.first!.top, 'nothing stands under the notch').toBeGreaterThanOrEqual(48)
    } finally { await page.close() }
  })
})
