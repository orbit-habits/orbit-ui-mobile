import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LoginContent } from '@/app/(auth)/login/login-content'
import { AuthPageFrame } from '@/components/auth/auth-page-frame'
import { GuidedSignInProvider } from '@/components/auth/guided-sign-in-provider'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { compileAppStylesheet, stubViewportMedia } from '@/__tests__/support/flow-layout'
import { resolveWebThemeVariables } from '@/lib/theme-dom'

// WHY: the App Router hooks need the Next.js runtime, which a still render does not have https://nextjs.org/docs/app/api-reference/functions/use-router
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/login',
}))

const screens = [{ width: 320, height: 640 }, { width: 360, height: 780 }, { width: 375, height: 667 }, { width: 412, height: 915 }, { width: 1023, height: 915 }, { width: 1352, height: 915 }]
  .flatMap((screen) => (['en', 'pt-BR'] as const).map((locale) => ({ ...screen, locale })))

describe('the guided sign-in email step in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => { stylesheet = await compileAppStylesheet() }, 30_000)
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(screens)('puts the field, Continue, the divider, Google and Apple in one column of one width and one height, in that order, with one label size and a legal line with no extra gaps, at $width x $height in $locale', async ({ width, height, locale }) => {
    vi.stubEnv('NEXT_PUBLIC_APPLE_CLIENT_ID', 'test-client')
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '')
    stubViewportMedia(width)
    const { container } = render(
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC">
        <GuidedSignInProvider><AuthPageFrame><LoginContent /></AuthPageFrame></GuidedSignInProvider>
      </NextIntlClientProvider>,
    )
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body style="margin:0">${container.innerHTML}</body></html>`)
      await loadAppFonts(page)
      const parts = await page.evaluate(() => {
        const rect = (element: Element | null) => {
          if (!element) return null
          const bounds = element.getBoundingClientRect()
          return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom }
        }
        const providers = [...document.querySelectorAll('[data-login-providers] button')]
        return {
          field: rect(document.querySelector('[data-login-column] [data-input-root]')),
          input: rect(document.querySelector('[data-login-column] input[name="email"]')),
          column: rect(document.querySelector('[data-login-column]')),
          block: rect(document.querySelector('[data-question-flow] [data-flow-scroll] > [role="presentation"]')),
          continue: rect(document.querySelector('[data-login-continue] button')),
          divider: rect(document.querySelector('[data-login-divider]')),
          google: rect(providers[0] ?? null),
          apple: rect(providers[1] ?? null),
          pinned: document.querySelectorAll('[data-flow-primary]').length,
          heights: [document.querySelector('[data-login-column] [data-focus-perimeter]'), document.querySelector('[data-login-continue] button'), ...providers]
            .map((element) => element!.getBoundingClientRect().height),
          labels: [document.querySelector('[data-login-continue] button')!, ...providers].map((button) => {
            const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT, { acceptNode: (node) => node.textContent!.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT })
            const text = walker.nextNode()!
            const style = getComputedStyle(text.parentElement!)
            const range = document.createRange()
            range.selectNodeContents(text)
            const lines = new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size
            return { size: style.fontSize, weight: style.fontWeight, lines }
          }),
          legalRoom: [...document.querySelectorAll('[data-question-flow] p a')].map((link) => {
            const style = getComputedStyle(link)
            return [parseFloat(style.marginLeft) + parseFloat(style.paddingLeft), parseFloat(style.marginRight) + parseFloat(style.paddingRight)]
          }),
        }
      })
      const report = JSON.stringify(parts)
      expect(parts.pinned, `the email step pins no action: ${report}`).toBe(0)
      const column = parts.column!
      for (const name of ['field', 'continue', 'google', 'apple'] as const) {
        const part = parts[name]
        expect(part, `${name} is drawn: ${report}`).not.toBeNull()
        expect(Math.abs(part!.left - column.left), `${name} starts on the column edge: ${report}`).toBeLessThanOrEqual(1)
        expect(Math.abs(part!.right - column.right), `${name} ends on the column edge: ${report}`).toBeLessThanOrEqual(1)
      }
      for (const height of parts.heights) expect(Math.abs(height - parts.heights[0]!), `the field and the three buttons share one height: ${report}`).toBeLessThanOrEqual(1)
      for (const label of parts.labels) expect(label, `the three button labels share one size and weight on one line: ${report}`).toEqual({ ...parts.labels[0], lines: 1 })
      expect(parts.legalRoom.length, `the legal line holds two links: ${report}`).toBe(2)
      for (const room of parts.legalRoom) expect(room, `a legal link adds no space beside its words: ${report}`).toEqual([0, 0])
      if (width >= 1024) {
        expect(column.right - column.left, `the column is at most 360 wide from 1024: ${report}`).toBeLessThanOrEqual(360)
        expect(Math.abs((column.left + column.right) / 2 - (parts.block!.left + parts.block!.right) / 2), `the column sits in the centre of the block from 1024: ${report}`).toBeLessThanOrEqual(1)
      } else {
        expect(Math.abs(column.left - parts.block!.left), `the column starts on the block edge below 1024: ${report}`).toBeLessThanOrEqual(1)
        expect(Math.abs(column.right - parts.block!.right), `the column ends on the block edge below 1024: ${report}`).toBeLessThanOrEqual(1)
      }
      const order = [parts.input!, parts.continue!, parts.divider!, parts.google!, parts.apple!]
      for (let index = 1; index < order.length; index += 1) {
        expect(order[index]!.top, `each part sits under the one before it: ${report}`).toBeGreaterThanOrEqual(order[index - 1]!.bottom - 0.5)
      }
    } finally { await page.close() }
  }, 60_000)
})
