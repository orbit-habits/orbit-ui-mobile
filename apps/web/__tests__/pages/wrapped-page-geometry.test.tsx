import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { RECAP_SHARE_PERIODS, buildWrappedSlides } from '@orbit/shared/utils'
import { createMockProfile, createMockRecap } from '@orbit/shared/__tests__/factories'
import type { Recap } from '@orbit/shared/types/gamification'
import { measureMomentWindow, windowProblems, NO_WINDOW_PROBLEMS, type WindowInsets } from '@/__tests__/support/moment-window'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  closeChrome,
  registerChromeLaunchHook,
  type Browser,
  type BrowserLaunch,
} from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/wrapped',
}))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
const READY_WRAPPED = { recap: { id: 'recap-1' }, isEmpty: false, isLoading: false, isError: false }
const wrapped = vi.hoisted(() => ({
  current: {} as { recap: { id: string } | null; isEmpty: boolean; isLoading: boolean; isError: boolean },
  recap: null as Recap | null,
  slides: [] as unknown[],
}))
vi.mock('@/hooks/use-referral', () => ({ useReferral: () => ({ stats: null, isError: false }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: createMockProfile({ weekStartDay: 1 }) }) }))
vi.mock('@/components/share/share-card-qr', () => ({ ShareCardQr: () => null }))
vi.mock('@/hooks/use-share-card', () => ({
  useShareCard: () => ({ captureRef: { current: null }, isSharing: false, hasError: false, canShareFiles: true, share: vi.fn(), download: vi.fn(), resetFeedback: vi.fn() }),
}))
vi.mock('@/hooks/use-wrapped', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-wrapped')>(),
  useWrapped: () => ({ ...wrapped.current, recap: wrapped.current.recap ? wrapped.recap : null, slides: wrapped.slides, refetch: vi.fn() }),
}))

import WrappedPage from '@/app/(app)/wrapped/page'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { useVersionGateStore } from '@/stores/version-gate-store'

const LOCALES = ['en', 'pt-BR'] as const
const COVER_STATES = [
  { state: 'ready', ...READY_WRAPPED },
  { state: 'loading', recap: null, isEmpty: false, isLoading: true, isError: false },
  { state: 'failed', recap: null, isEmpty: false, isLoading: false, isError: true },
  { state: 'empty', recap: null, isEmpty: true, isLoading: false, isError: false },
]
const NONE: WindowInsets = { top: 0, bottom: 0, left: 0, right: 0 }
const WINDOWS = [
  { width: 360, height: 640, insets: NONE },
  { width: 412, height: 400, insets: NONE },
  { width: 412, height: 915, insets: { top: 24, bottom: 34, left: 0, right: 0 } },
  { width: 844, height: 390, insets: { top: 0, bottom: 21, left: 44, right: 44 } },
  { width: 1440, height: 900, insets: NONE },
]
const COVER_CASES = COVER_STATES.flatMap((cover) => WINDOWS.flatMap((window) => [false, true].flatMap((reloadBanner) =>
  LOCALES.map((locale) => ({ ...cover, ...window, reloadBanner, locale })),
)))

describe('WrappedPage cover geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string

  registerChromeLaunchHook(beforeAll, async (launch) => {
    browserLaunch = launch
    browser = await browserLaunch
  })

  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })

  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  beforeEach(() => {
    useVersionGateStore.setState(useVersionGateStore.getInitialState())
    wrapped.current = READY_WRAPPED
    wrapped.recap = createMockRecap()
    wrapped.slides = buildWrappedSlides(wrapped.recap)
  })

  function renderPage(locale: 'en' | 'pt-BR' = 'en') {
    const messages = locale === 'en' ? en : pt
    const view = render(
      <NextIntlClientProvider locale={locale} messages={messages}><WrappedPage /></NextIntlClientProvider>,
    )
    return { container: view.container, messages }
  }

  async function openPage(viewport: { width: number; height: number }, container: HTMLElement, insets: WindowInsets = NONE, mode?: 'dark' | 'light') {
    await act(async () => {})
    const page = await browser.newPage({ viewport })
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
    const theme = mode ? Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value};`).join('') : ''
    await page.setContent(`<style>${stylesheet}${theme ? `:root{${theme}}` : ''}body{margin:0}</style>${container.innerHTML}`)
    await loadAppFonts(page)
    return page
  }

  it.each(COVER_CASES)(
    'keeps the $state cover whole at $width by $height with insets, banner $reloadBanner, in $locale',
    async ({ state, width, height, insets, reloadBanner, locale, ...wrappedState }) => {
      wrapped.current = wrappedState
      if (reloadBanner) useVersionGateStore.getState().requireReload('appUpdated')
      const { container, messages } = renderPage(locale)
      const page = await openPage({ width, height }, container, insets)
      try {
        const measured = await measureMomentWindow(page, insets)
        const context = JSON.stringify({ problems: windowProblems(measured), boxes: measured.boxes })
        expect(windowProblems(measured), context).toEqual(NO_WINDOW_PROBLEMS)
        const back = measured.boxes[messages.common.backToProfile]!
        expect(back, 'the back control is on the screen').toBeDefined()
        expect(back.top).toBeGreaterThanOrEqual(insets.top)
        expect(back.left).toBeGreaterThanOrEqual(insets.left)
        const banner = await page.evaluate(() => {
          const box = document.querySelector('[data-update-banner]')?.getBoundingClientRect()
          return box ? { y: box.y, height: box.height } : null
        })
        expect(banner !== null, 'the banner shows when the reload is asked').toBe(reloadBanner)
        if (banner) expect(back.top, 'the back control stands under the banner').toBeGreaterThanOrEqual(banner.y + banner.height - 0.5)
        expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), 'the page does not scroll').toBeLessThanOrEqual(0)
        expect(await page.locator('h1').count()).toBe(state === 'loading' ? 0 : 1)
        const names = Object.keys(measured.boxes)
        if (state === 'ready') expect(names).toContain(messages.wrapped.start)
        if (state === 'failed') expect(names).toContain(messages.wrapped.retry)
        expect(await page.getByRole('radio').count()).toBe(state === 'ready' || state === 'empty' ? 3 : 0)
      } finally { await page.close() }
    },
  )

  it.each([412, 1200, 1600])('puts the start button on the line of the title at %ipx', async (width) => {
    const { container, messages } = renderPage()
    const page = await openPage({ width, height: 900 }, container)
    try {
      const measured = await measureMomentWindow(page)
      expect(windowProblems(measured)).toEqual(NO_WINDOW_PROBLEMS)
      const title = await page.locator('h1').boundingBox()
      const start = measured.boxes[messages.wrapped.start]!
      expect(Math.abs(start.left - title!.x), 'the start button and the title share the start edge').toBeLessThanOrEqual(1)
      expect(start.right - start.left, 'the start button has the width of its word').toBeLessThanOrEqual(360)
    } finally { await page.close() }
  })

  it.each(LOCALES.flatMap((locale) => (['dark', 'light'] as const).map((mode) => ({ locale, mode }))))(
    'draws the period words of the cover from the paper in $locale, $mode',
    async ({ locale, mode }) => {
      const { messages } = renderPage(locale)
      const page = await browser.newPage({ viewport: { width: 320, height: 800 } })
      try {
        const titles = new Set<string>()
        for (const period of RECAP_SHARE_PERIODS) {
          fireEvent.click(screen.getByRole('radio', { name: messages.wrapped.periods[period] }))
          await act(async () => {})
          const group = screen.getByRole('radiogroup', { name: messages.wrapped.periodGroup })
          expect(within(group).getAllByRole('radio').filter((radio) => radio.getAttribute('aria-checked') === 'true')).toHaveLength(1)
          expect(within(group).getByRole('radio', { name: messages.wrapped.periods[period] })).toHaveAttribute('aria-checked', 'true')
          titles.add(screen.getByRole('heading', { level: 1 }).textContent)
          const themeStyle = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
          await page.setContent(`<html class="${mode}" style="${themeStyle}"><style>${stylesheet}body{margin:0}</style><body>${document.body.innerHTML}</body></html>`)
          await loadAppFonts(page)
          const words = await page.evaluate((label) => {
            const radios = [...document.querySelector(`[aria-label="${label}"]`)!.querySelectorAll('button')]
            return radios.map((radio) => {
              const box = radio.getBoundingClientRect()
              return { on: radio.getAttribute('aria-checked') === 'true', color: getComputedStyle(radio).color, height: box.height, right: box.right, top: Math.round(box.top) }
            })
          }, messages.wrapped.periodGroup)
          expect(words).toHaveLength(3)
          expect(new Set(words.map((word) => word.top)).size, 'the three words stand on one line').toBe(1)
          for (const word of words) {
            expect(word.color).toBe(word.on ? 'rgb(255, 255, 255)' : 'rgb(255, 217, 197)')
            expect(word.height).toBeGreaterThanOrEqual(44)
            expect(word.right).toBeLessThanOrEqual(320)
          }
        }
        expect(titles.size, 'each period has its own title').toBe(3)
      } finally { await page.close() }
    },
  )

  it.each(WINDOWS.filter((window) => window.width !== 412 || window.height !== 400))(
    'restores the cover inside the insets after closing the player at $width by $height',
    async ({ width, height, insets }) => {
      const { container, messages } = renderPage()
      fireEvent.click(screen.getByRole('button', { name: messages.wrapped.start }))
      fireEvent.click(screen.getByRole('button', { name: messages.wrapped.close }))
      await act(async () => {})
      expect(container.querySelector('[role="dialog"]')).toBeNull()
      const page = await openPage({ width, height }, container, insets)
      try {
        const measured = await measureMomentWindow(page, insets)
        expect(windowProblems(measured), JSON.stringify(windowProblems(measured))).toEqual(NO_WINDOW_PROBLEMS)
        const back = measured.boxes[messages.common.backToProfile]!
        expect(back.top).toBeGreaterThanOrEqual(insets.top)
        expect(back.top).toBeLessThanOrEqual(insets.top + 8)
        expect(back.left).toBeGreaterThanOrEqual(insets.left)
      } finally { await page.close() }
    },
  )
})
