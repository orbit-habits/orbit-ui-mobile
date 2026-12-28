import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Page } from '@playwright/test'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createMockProfile, createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { buildWrappedSlides } from '@orbit/shared/utils'
import type { Recap } from '@orbit/shared/types/gamification'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import {
  closeChrome,
  registerChromeLaunchHook,
  type Browser,
  type BrowserLaunch,
} from '@/__tests__/support/chromium'

const wrapped = vi.hoisted(() => ({
  recap: null as Recap | null,
  slides: [] as unknown[],
}))

vi.mock('@/hooks/use-referral', () => ({ useReferral: () => ({ stats: null, isError: false }) }))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: createMockProfile({ weekStartDay: 1 }) }),
}))

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/wrapped',
}))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/hooks/use-wrapped', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-wrapped')>(),
  useWrapped: () => ({
    recap: wrapped.recap,
    slides: wrapped.slides,
    isEmpty: false,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))
vi.mock('@/components/share/share-card-qr', () => ({ ShareCardQr: () => null }))
vi.mock('@/hooks/use-share-card', () => ({
  useShareCard: () => ({
    captureRef: { current: null },
    isSharing: false,
    hasError: false,
    canShareFiles: true,
    share: vi.fn(),
    download: vi.fn(),
    resetFeedback: vi.fn(),
  }),
}))

import WrappedPage from '@/app/(app)/wrapped/page'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useVersionGateStore } from '@/stores/version-gate-store'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { measureMomentWindow, windowProblems, NO_WINDOW_PROBLEMS } from '@/__tests__/support/moment-window'

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 640, height: 360 },
  { width: 412, height: 700 },
  { width: 500, height: 706 },
  { width: 412, height: 800 },
  { width: 1440, height: 900 },
].concat([{ width: 844, height: 390 }]).flatMap((viewport) => [
  { ...viewport, locale: 'en', toast: false, safeArea: false },
  { ...viewport, locale: 'en', toast: true, safeArea: false },
  { ...viewport, locale: 'pt-BR', toast: true, safeArea: false },
  ...([320, 412, 500, 844].includes(viewport.width) ? [{ ...viewport, locale: 'pt-BR', toast: viewport.width !== 844, safeArea: true }] : []),
])

function playerInsets(width: number, safeArea: boolean) {
  if (!safeArea) return { top: 0, bottom: 0, left: 0, right: 0 }
  return width === 844
    ? { top: 0, bottom: 21, left: 44, right: 44 }
    : { top: 24, bottom: 34, left: 0, right: 0 }
}

describe('WrappedPage player reload banner geometry in Chromium', () => {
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

  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  beforeEach(() => {
    expect(browser.contexts(), 'previous geometry case released its contexts').toHaveLength(0)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 1, 12))
    useVersionGateStore.setState(useVersionGateStore.getInitialState())
    useAppToastStore.setState({ currentToast: null, queue: [] })
    wrapped.recap = createMockRecap({ metrics: createMockRetrospectiveMetrics({ periodDays: 4 }) })
    wrapped.slides = buildWrappedSlides(wrapped.recap)
  })

  async function createPage(options: Parameters<Browser['newContext']>[0]) {
    const controller = new AbortController()
    const contextLaunch = browser.newContext(options)
    onTestFinished(async () => {
      controller.abort()
      await (await contextLaunch).close()
    })
    const context = await contextLaunch
    controller.signal.throwIfAborted()
    const page = await context.newPage()
    controller.signal.throwIfAborted()
    return { page, signal: controller.signal }
  }

  async function slideBoxes(page: Page, markup: string, insets: { top: number; bottom: number; left: number; right: number }) {
    await page.evaluate((html) => { document.body.innerHTML = html }, markup)
    return await measureMomentWindow(page, insets)
  }

  it.each(VIEWPORTS)('keeps the words, the controls and the notices of every slide inside the window at $width by $height in $locale, toast $toast, safe area $safeArea', async ({ locale, toast, safeArea = false, ...viewport }) => {
    const { page, signal } = await createPage({ viewport })
    const messages = locale === 'en' ? en : pt
    const insets = playerInsets(viewport.width, safeArea)
    useVersionGateStore.getState().requireReload('appUpdated')
    if (toast) {
      useAppToastStore.getState().showToast({
        kind: 'neutral', message: messages.errors.api.appUpdated, actionLabel: messages.errors.api.reload, onAction: vi.fn(),
      })
    }
    const { container, getByTestId } = render(
      <NextIntlClientProvider locale={locale} messages={messages}><WrappedPage /></NextIntlClientProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: messages.wrapped.start }))
    await waitFor(() => expect(container.querySelectorAll('[role="dialog"] :is([data-update-live-region], [data-kind])')).toHaveLength(toast ? 2 : 1))
    if (toast) fireEvent.pointerEnter(container.querySelector('[role="dialog"] [data-kind="neutral"]')!)

    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
    await page.setContent(`<style>${stylesheet}body{margin:0}</style>`)
    await loadAppFonts(page)

    for (const [index, slide] of (wrapped.slides as { id: string }[]).entries()) {
      signal.throwIfAborted()
      expect(container.querySelector('[role="progressbar"]'), `slide ${slide.id} progress`).toHaveAttribute('aria-valuenow', String(index + 1))
      const measured = await slideBoxes(page, container.innerHTML, insets)
      signal.throwIfAborted()
      const context = `slide ${slide.id} ${JSON.stringify({ problems: windowProblems(measured), boxes: measured.boxes })}`
      expect(windowProblems(measured), context).toEqual(NO_WINDOW_PROBLEMS)
      const last = index === wrapped.slides.length - 1
      const names = Object.keys(measured.boxes)
      if (last) {
        expect(names.filter((name) => [messages.shareCard.share, messages.shareCard.download, messages.wrapped.close].includes(name)).sort((a, b) => a.localeCompare(b)), context)
          .toEqual([messages.shareCard.share, messages.shareCard.download, messages.wrapped.close].sort((a, b) => a.localeCompare(b)))
      } else {
        expect(names, context).toContain(messages.wrapped.close)
      }
      const notice = await page.evaluate(() => [...document.querySelectorAll('[data-update-banner], [data-kind]')].map((part) => {
        const box = part.getBoundingClientRect()
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }
      }))
      expect(notice, context).toHaveLength(toast ? 2 : 1)
      for (const part of notice) {
        expect(part.left, context).toBeGreaterThanOrEqual(insets.left)
        expect(part.right, context).toBeLessThanOrEqual(viewport.width - insets.right)
        expect(part.bottom, context).toBeLessThanOrEqual(viewport.height - insets.bottom + 0.5)
        expect(part.top, context).toBeGreaterThanOrEqual(0)
      }

      if (!last) fireEvent.click(getByTestId('wrapped-next-zone'))
    }
  })

  it.each([320, 360, 384, 412].flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale }))))(
    'keeps the figure, the weekday bars and the share card of every slide in the column at $width px in $locale', async ({ width, locale }) => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
      const { page, signal } = await createPage({ viewport: { width, height: 740 }, reducedMotion: 'reduce' })
      const messages = locale === 'en' ? en : pt
      const { container, getByTestId } = render(<NextIntlClientProvider locale={locale} messages={messages}><WrappedPage /></NextIntlClientProvider>)
      fireEvent.click(screen.getByRole('button', { name: messages.wrapped.start }))
      await act(async () => {})
      await page.setContent(`<style>${stylesheet}body{margin:0}</style>`)
      await loadAppFonts(page)

      for (const [index, slide] of (wrapped.slides as { id: string }[]).entries()) {
        signal.throwIfAborted()
        const measured = await slideBoxes(page, container.innerHTML, { top: 0, bottom: 0, left: 0, right: 0 })
        signal.throwIfAborted()
        const context = `slide ${slide.id}: ${JSON.stringify({ problems: windowProblems(measured), boxes: measured.boxes })}`
        expect(windowProblems(measured), context).toEqual(NO_WINDOW_PROBLEMS)
        const counted = await page.evaluate(() => ({
          bars: document.querySelectorAll('.k-seven [role="listitem"]').length,
          figures: document.querySelectorAll('[data-scene="huge"]').length,
          cards: document.querySelectorAll('[data-testid="wrapped-slide-share"]').length,
        }))
        if (slide.id === 'consistency') expect(counted.bars, context).toBe(7)
        else expect(counted.bars, context).toBe(0)
        expect(counted.figures > 0, `slide ${slide.id} figure`).toBe(['completions', 'activeDays', 'streak'].includes(slide.id))
        if (index < wrapped.slides.length - 1) fireEvent.click(getByTestId('wrapped-next-zone'))
      }
    })

  it.each([
    { width: 320, height: 568 },
    { width: 640, height: 360 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ])('leaves room under the last slide ways with no notice at $width by $height', async (viewport) => {
    const { page } = await createPage({ viewport })
    const { container, getByTestId } = render(<NextIntlClientProvider locale="en" messages={en}><WrappedPage /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: en.wrapped.start }))
    for (let index = 1; index < wrapped.slides.length; index += 1) fireEvent.click(getByTestId('wrapped-next-zone'))
    await act(async () => {})
    expect(container.querySelector('[role="dialog"] [data-update-banner], [role="dialog"] [data-kind]')).toBeNull()
    await page.setContent(`<style>${stylesheet}body{margin:0}</style>${container.innerHTML}`)
    const measured = await measureMomentWindow(page)
    expect(windowProblems(measured), JSON.stringify({ problems: windowProblems(measured), boxes: measured.boxes })).toEqual(NO_WINDOW_PROBLEMS)
    const lowest = Math.max(...[en.shareCard.share, en.shareCard.download, en.wrapped.close].map((name) => measured.boxes[name]!.bottom))
    expect(viewport.height - lowest, 'the last way stands off the window edge').toBeGreaterThanOrEqual(8)
  })

  it.each(['dark', 'light'] as const)('gives the close target a 44 px hit layer, the hover fill of a round control, and a press that shows in %s mode', async (mode) => {
    const { page } = await createPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}><WrappedPage /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: en.wrapped.start }))
    await act(async () => {})
    try {
      const declarations = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value};`).join('')
      await page.setContent(`<style>${stylesheet}:root{${declarations}} body{margin:0} button{transition:none !important}</style>${container.innerHTML}`)
      const close = page.getByRole('button', { name: en.wrapped.close, exact: true })
      const bounds = await close.boundingBox()
      expect(bounds!.width).toBeGreaterThanOrEqual(44)
      expect(bounds!.height).toBeGreaterThanOrEqual(44)
      const read = () => close.evaluate((element) => {
        const style = getComputedStyle(element)
        const before = getComputedStyle(element, '::before')
        return { background: style.backgroundColor, overflow: style.overflow, hit: [before.content, before.inset, before.backgroundColor], look: [style.color, style.transform, style.opacity].join('|') }
      })
      const rest = await read()
      expect(rest, 'the ::before is an unpainted, unclipped hit layer').toMatchObject({ background: 'rgba(0, 0, 0, 0)', overflow: 'visible', hit: ['""', '0px', 'rgba(0, 0, 0, 0)'] })
      const hoverFill = await close.evaluate((element) => {
        const probe = document.createElement('span')
        probe.style.backgroundColor = 'var(--bg-hover)'
        element.append(probe)
        const color = getComputedStyle(probe).backgroundColor
        probe.remove()
        return color
      })
      await close.hover()
      expect((await read()).background, 'a hover fills the circle of the round control').toBe(hoverFill)
      await page.mouse.down()
      const pressed = await read()
      expect(pressed.background, 'a press keeps the hover fill and paints no other').toBe(hoverFill)
      expect(pressed.look, 'a press shows its feedback').not.toBe(rest.look)
      await page.mouse.up()
    } finally { await page.close() }
  })
})
