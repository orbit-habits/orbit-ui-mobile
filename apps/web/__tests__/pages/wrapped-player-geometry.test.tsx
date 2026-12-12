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
import { enableTestFlags, resetTestFlags } from '@orbit/shared/test-support/flag-state'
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

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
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
import { SPACING } from '@orbit/shared/theme'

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

  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); resetTestFlags() })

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

  async function measureSlide(page: Page, markup: string) {
    return await page.evaluate((slideMarkup) => {
      document.body.innerHTML = slideMarkup
      const dialog = document.querySelector('[role="dialog"]')!
      const notice = dialog.querySelector('[data-shell-notice]')!
      const pager = dialog.querySelector('[data-testid="wrapped-pager"]')!
      const frame = dialog.querySelector('[data-testid="wrapped-frame"]')!.getBoundingClientRect()
      const banner = notice.querySelector('[data-update-banner]')!.getBoundingClientRect()
      const slideParts = dialog.querySelectorAll('[data-testid="wrapped-motion-part"]')
      const close = dialog.querySelector('button')!
      const unavailableValueOverflow = [...dialog.querySelectorAll('[data-unavailable]')].filter((column) => {
        const bounds = column.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(column.firstElementChild!)
        return [...range.getClientRects()].some((text) => text.left < bounds.left - 0.5 || text.right > bounds.right + 0.5)
      }).length
      const atStart = {
        undersizedControls: [...dialog.querySelectorAll('button')].filter((button) => {
          const bounds = button.getBoundingClientRect()
          return bounds.width > 0 && bounds.height > 0 && (bounds.width < 44 || bounds.height < 44)
        }).map((button) => ({
          name: button.getAttribute('aria-label') ?? button.textContent,
          target: button.getAttribute('data-testid'),
          width: button.getBoundingClientRect().width,
          height: button.getBoundingClientRect().height,
        })),
        unavailableColumnCount: dialog.querySelectorAll('[data-unavailable]').length,
        unavailableValueOverflow,
        controls: [...dialog.querySelectorAll('button, h1, h2, p, [data-shell-notice], [data-testid="wrapped-pager"]')].map((element) => {
          const bounds = element.getBoundingClientRect()
          return { left: bounds.left, right: bounds.right }
        }),
        closeTop: close.getBoundingClientRect().top,
        closeBottom: close.getBoundingClientRect().bottom,
        noticeTop: notice.getBoundingClientRect().top,
        noticeBottom: notice.getBoundingClientRect().bottom,
        pagerPadding: { top: Number.parseFloat(getComputedStyle(pager).paddingTop), bottom: Number.parseFloat(getComputedStyle(pager).paddingBottom) },
        noticeToPagerSpace: pager.querySelector('[data-index]')!.getBoundingClientRect().top
          - [...notice.children].filter((part) => part.childElementCount > 0).at(-1)!.getBoundingClientRect().bottom,
        pagerTop: pager.getBoundingClientRect().top,
        pagerBottom: pager.getBoundingClientRect().bottom,
        pagerActions: [...pager.querySelectorAll('button')].map((button) => ({
          text: button.textContent, top: button.getBoundingClientRect().top,
          left: button.getBoundingClientRect().left, right: button.getBoundingClientRect().right,
          width: button.getBoundingClientRect().width,
        })),
        pagerWidth: pager.querySelector('[data-slot="action-row"]')!.getBoundingClientRect().width,
        bannerInset: { left: banner.left - frame.left, right: frame.right - banner.right },
      }
      const scroller = dialog.querySelector('[data-testid="wrapped-page-scroll"]') ?? dialog
      scroller.scrollTop = scroller.scrollHeight
      return {
        ...atStart,
        closeTopAtEnd: close.getBoundingClientRect().top,
        closeBottomAtEnd: close.getBoundingClientRect().bottom,
        pagerBottomAtEnd: pager.getBoundingClientRect().bottom,
        noticeTopAtEnd: notice.getBoundingClientRect().top,
        lastSlidePartBottomAtEnd: [...slideParts].at(-1)!.getBoundingClientRect().bottom,
      }
    }, markup)
  }

  function expectPagerActions(measured: Awaited<ReturnType<typeof measureSlide>>, labels: string[]) {
    const actions = measured.pagerActions
    if (actions.reduce((sum, action) => sum + action.width, (actions.length - 1) * 12) <= measured.pagerWidth) {
      expect(new Set(actions.map((action) => action.top)).size).toBe(1)
      for (let index = 1; index < actions.length; index += 1) {
        expect(actions[index]!.left - actions[index - 1]!.right).toBe(12)
      }
    }
    expect(actions.map((action) => action.text)).toEqual(labels)
  }

  it.each(VIEWPORTS)('keeps the banner and pager in view on every slide at $width by $height in $locale, toast $toast, safe area $safeArea', async ({ locale, toast, safeArea = false, ...viewport }) => {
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
    await waitFor(() => expect(container.querySelectorAll('[role="dialog"] [data-shell-notice] :is([data-update-live-region], [data-kind])')).toHaveLength(toast ? 2 : 1))
    if (toast) fireEvent.pointerEnter(container.querySelector('[role="dialog"] [data-kind="neutral"]')!)

    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
    await page.setContent(`<style>${stylesheet}</style>`)
    await loadAppFonts(page)

    for (const [index, slide] of (wrapped.slides as { id: string }[]).entries()) {
      signal.throwIfAborted()
      expect(container.querySelector('[data-testid="wrapped-pager"] [data-index]'), `slide ${slide.id} pager index`)
        .toHaveAttribute('data-index', String(index))
      const measured = await measureSlide(page, container.innerHTML)
      signal.throwIfAborted()

      expectPagerActions(measured, slide.id === 'share'
        ? [messages.wrapped.previous, messages.shareCard.download, messages.shareCard.share]
        : [messages.wrapped.previous, messages.wrapped.next])

      const pagerPadding = viewport.height <= 400 ? 12 : 16
      expect(measured.pagerPadding, `slide ${slide.id} pager vertical padding under the in-flow notice (Orbit Wrapped.dc.html pager, 12 at 400 px height or less)`)
        .toEqual({ top: 0, bottom: pagerPadding })
      expect(measured.noticeToPagerSpace, `slide ${slide.id} space between the notice and the pager`)
        .toBeGreaterThanOrEqual(SPACING.s8)
      expect(measured.pagerBottom, `slide ${slide.id} pager bottom`)
        .toBeLessThanOrEqual(viewport.height - insets.bottom)
      for (const control of measured.controls) {
        expect(control.left).toBeGreaterThanOrEqual(insets.left)
        expect(control.right).toBeLessThanOrEqual(viewport.width - insets.right)
      }
      expect(measured.unavailableColumnCount).toBe(slide.id === 'consistency' ? 3 : 0)
      expect(measured.unavailableValueOverflow).toBe(0)
      expect(measured.undersizedControls, `slide ${slide.id} control targets`).toEqual([])
      expect(measured.closeTop).toBeGreaterThanOrEqual(insets.top)
      expect(measured.closeBottom).toBeLessThanOrEqual(viewport.height)
      expect(measured.closeTopAtEnd).toBeGreaterThanOrEqual(0)
      expect(measured.closeBottomAtEnd).toBeLessThanOrEqual(viewport.height)
      expect(measured.pagerBottomAtEnd).toBeLessThanOrEqual(viewport.height - insets.bottom)
      expect(measured.bannerInset).toEqual({ left: 0, right: 0 })
      expect(measured.noticeTop).toBeGreaterThanOrEqual(0)
      expect(measured.noticeBottom).toBeLessThanOrEqual(measured.pagerTop + 0.5)
      expect(measured.lastSlidePartBottomAtEnd).toBeLessThanOrEqual(measured.noticeTopAtEnd + 0.5)

      if (index < wrapped.slides.length - 1) fireEvent.click(getByTestId('wrapped-next-zone'))
    }
  })

  it.each([320, 360, 384, 412].flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale }))))(
    'keeps every guided slide inside the column with no clipped text, and the share slide Orbit and preview in view, at $width px in $locale', async ({ width, locale }) => {
      enableTestFlags('orbit_guided_flows')
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
      const height = 740
      const { page, signal } = await createPage({ viewport: { width, height }, reducedMotion: 'reduce' })
      const messages = locale === 'en' ? en : pt
      const { container, getByTestId } = render(<NextIntlClientProvider locale={locale} messages={messages}><WrappedPage /></NextIntlClientProvider>)
      fireEvent.click(screen.getByRole('button', { name: messages.wrapped.start }))
      await act(async () => {})
      await page.setContent(`<style>${stylesheet}</style>`)
      await loadAppFonts(page)

      for (const [index, slide] of (wrapped.slides as { id: string }[]).entries()) {
        signal.throwIfAborted()
        expect(container.querySelector('[data-testid="wrapped-slide-travel"]'), `slide ${slide.id} is guided`).not.toBeNull()
        const measured = await page.evaluate((markup) => {
          document.body.innerHTML = markup
          const scroller = document.querySelector('[data-testid="wrapped-page-scroll"]')!
          const column = scroller.getBoundingClientRect()
          const outside = (rect: DOMRect) => rect.width > 0 && (rect.left < column.left - 0.5 || rect.right > column.right + 0.5)
          const parts = [...scroller.querySelectorAll('[data-testid="wrapped-motion-part"]')]
          const clippedParts = parts.filter((part) => outside(part.getBoundingClientRect())).map((part) => part.textContent.slice(0, 40))
          const clippedText = parts.flatMap((part) => {
            const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT)
            const found: string[] = []
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!node.textContent?.trim() || node.parentElement?.closest('[data-wrapped-figure="primary"]')) continue
              const range = document.createRange()
              range.selectNodeContents(node)
              if ([...range.getClientRects()].some(outside)) found.push(node.textContent.trim().slice(0, 40))
            }
            return found
          })
          scroller.scrollTop = scroller.scrollHeight
          const view = scroller.getBoundingClientRect()
          const inView = (selector: string) => {
            const element = scroller.querySelector(selector)
            if (!element) return null
            const rect = element.getBoundingClientRect()
            return rect.left >= view.left - 0.5 && rect.right <= view.right + 0.5 && rect.bottom <= view.bottom + 0.5
          }
          return { clippedParts, clippedText, pageWidth: document.documentElement.scrollWidth, orbit: inView('[data-asset="orbit-mascot"]'), preview: inView('[data-wrapped-figure="primary"]') }
        }, container.innerHTML)
        signal.throwIfAborted()
        const evidence = `slide ${slide.id}: ${JSON.stringify(measured)}`
        expect(measured.clippedParts, evidence).toEqual([])
        expect(measured.clippedText, evidence).toEqual([])
        expect(measured.pageWidth, evidence).toBeLessThanOrEqual(width)
        if (slide.id === 'share') {
          expect(measured.orbit, evidence).toBe(true)
          expect(measured.preview, evidence).toBe(true)
        }
        if (index < wrapped.slides.length - 1) fireEvent.click(getByTestId('wrapped-next-zone'))
      }
    })

  it.each([
    { width: 320, height: 568 },
    { width: 640, height: 360 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ])('gives the pager the drawing padding with no notice at $width by $height', async (viewport) => {
    const { page } = await createPage({ viewport })
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}><WrappedPage /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: en.wrapped.start }))
    await act(async () => {})
    expect(container.querySelector('[role="dialog"] [data-update-banner], [role="dialog"] [data-kind]')).toBeNull()
    await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
    const measured = await page.locator('[data-testid="wrapped-pager"]').evaluate((pager) => ({
      top: Number.parseFloat(getComputedStyle(pager).paddingTop),
      bottom: Number.parseFloat(getComputedStyle(pager).paddingBottom),
      pagerBottom: pager.getBoundingClientRect().bottom,
    }))
    const pagerPadding = viewport.height <= 400 ? 12 : 16
    expect(measured, 'pager vertical padding (Orbit Wrapped.dc.html pager, 12 at 400 px height or less)')
      .toMatchObject({ top: pagerPadding, bottom: pagerPadding })
    expect(measured.pagerBottom).toBeLessThanOrEqual(viewport.height)
  })

  it.each([
    { width: 412, height: 915, top: 24, bottom: 34, left: 0, right: 0 },
    { width: 844, height: 390, top: 0, bottom: 21, left: 44, right: 44 },
    { width: 844, height: 390, top: 0, bottom: 0, left: 0, right: 0 },
    { width: 1200, height: 900, top: 0, bottom: 0, left: 0, right: 0 },
    { width: 1600, height: 900, top: 0, bottom: 0, left: 0, right: 0 },
  ])('restores the cover inset after closing the player at $width', async ({ width, height, ...insets }) => {
    const { page } = await createPage({ viewport: { width, height } })
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}><WrappedPage /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: en.wrapped.start }))
    fireEvent.click(screen.getByRole('button', { name: en.wrapped.close }))
    await act(async () => {})
    try {
      const session = await page.context().newCDPSession(page)
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      const back = (await page.getByRole('button', { name: en.common.backToProfile }).boundingBox())!
      expect(back.y).toBe(insets.top + 4)
      expect(back.x).toBe((width - Math.min(width, 900)) / 2 + insets.left + 16)
      expect(back.x + back.width).toBeLessThanOrEqual(width - insets.right)
      expect(container.querySelector('[role="dialog"]')).toBeNull()
    } finally { await page.close() }
  })

  it.each(['dark', 'light'] as const)('fills the whole close target on hover and press in %s mode', async (mode) => {
    const { page } = await createPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}><WrappedPage /></NextIntlClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: en.wrapped.start }))
    await act(async () => {})
    try {
      const declarations = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value};`).join('')
      await page.setContent(`<style>${stylesheet}:root{${declarations}} button{transition:none !important}</style>${container.innerHTML}`)
      const close = page.getByRole('button', { name: en.wrapped.close, exact: true })
      const bounds = await close.boundingBox()
      expect(bounds!.width).toBeGreaterThanOrEqual(44)
      expect(bounds!.height).toBeGreaterThanOrEqual(44)
      const readFill = () => close.evaluate((element) => {
        const style = getComputedStyle(element)
        const probe = document.createElement('span')
        probe.style.backgroundColor = 'var(--bg-hover)'
        element.append(probe)
        const expected = getComputedStyle(probe).backgroundColor
        probe.remove()
        return {
          background: style.backgroundColor, expected, overflow: style.overflow,
          before: [getComputedStyle(element, '::before').content, getComputedStyle(element, '::before').inset, getComputedStyle(element, '::before').backgroundColor],
          after: getComputedStyle(element, '::after').content,
        }
      })
      await close.hover()
      const hovered = await readFill()
      expect(hovered, 'the fill is the target\'s own, and the ::before is its unpainted, unclipped hit layer').toMatchObject({ background: hovered.expected, overflow: 'visible', before: ['""', '0px', 'rgba(0, 0, 0, 0)'], after: 'none' })
      await page.mouse.down()
      const pressed = await readFill()
      expect(pressed.background).toBe(pressed.expected)
      await page.mouse.up()
    } finally { await page.close() }
  })
})
