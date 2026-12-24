import { settleAnimations } from '@/e2e/layout/settle-animations'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { referralKeys } from '@orbit/shared/query'
import { referralDashboardSchema } from '@orbit/shared/types/referral'
import { ShareCardSheet } from '@/components/share/share-card-sheet'
import { measureSplitSegmentWords, mountMeasuredSegmentedControls } from '@/__tests__/support/segmented-control-geometry'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('@/hooks/use-wrapped', () => ({ useWrapped: () => ({ recap: createMockRecap({ metrics: createMockRetrospectiveMetrics({ completionRate: 100 }) }), isLoading: false, isError: false }) }))
vi.mock('@/hooks/use-share-card', () => ({ useShareCard: () => ({ captureRef: { current: null }, isSharing: false, hasError: false, canShareFiles: true }) }))

describe('Share progress sheet geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  let queryClient: QueryClient
  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(referralKeys.all, referralDashboardSchema.parse({
      code: 'PREVIEW',
      link: 'https://app.useorbit.org/r/PREVIEW',
      stats: {
        referralCode: 'PREVIEW',
        referralLink: 'https://app.useorbit.org/r/PREVIEW',
        successfulReferrals: 0,
        pendingReferrals: 0,
        maxReferrals: 10,
        rewardType: 'pro_days',
        discountPercent: 10,
        proDaysPerReferral: 7,
      },
    }))
  })
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterEach(() => { cleanup(); queryClient.clear() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([320, 360, 412, 1352].flatMap((width) => (['en', 'pt-BR'] as const).flatMap((locale) => [1, 2].map((scale) => ({ width, locale, scale })))))('fits the real sheet period selector at $width in $locale and scale $scale', async ({ width, locale, scale }) => {
    render(<QueryClientProvider client={queryClient}><NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}><ShareCardSheet onClose={vi.fn()} /></NextIntlClientProvider></QueryClientProvider>)
    const dialog = screen.getByRole('dialog')
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${dialog.outerHTML}`)
      await loadAppFonts(page)
      await mountMeasuredSegmentedControls(page)
      await page.locator('[role="dialog"]').evaluate(settleAnimations)
      const emptyFeedbackHeights = await page.locator('p[role="alert"], p[role="status"]').evaluateAll((messages) => messages.map((message) => message.getBoundingClientRect().height))
      expect(emptyFeedbackHeights).toEqual([0, 0])
      await page.evaluate((scale) => { document.documentElement.style.fontSize = `${16 * scale}px` }, scale)
      await vi.waitFor(async () => {
        const geometry = await page.locator('[data-segmented-control]').evaluate((group) => {
          const bounds = group.getBoundingClientRect()
          const segments = [...group.querySelectorAll('[role="radio"], [data-menu-trigger]')].map((segment) => {
            const box = segment.getBoundingClientRect()
            const range = document.createRange()
            range.selectNodeContents(segment)
            return {
              height: box.height, top: box.top,
              lines: new Set([...range.getClientRects()].map((fragment) => Math.round(fragment.top))).size,
              contained: box.left >= bounds.left - 8 && box.right <= bounds.right + 8,
            }
          })
          return { folded: group.querySelector('[data-menu-trigger]') !== null, width: bounds.width, segments }
        })
        expect(await page.evaluate(measureSplitSegmentWords)).toEqual([])
        expect(geometry.width).toBeGreaterThan(0)
        expect(geometry.segments).toHaveLength(geometry.folded ? 1 : 3)
        if (scale === 1) expect(geometry.folded, JSON.stringify(geometry)).toBe(false)
        expect(new Set(geometry.segments.map((segment) => segment.top)).size).toBe(1)
        for (const segment of geometry.segments) {
          expect(segment.height).toBeGreaterThanOrEqual(44)
          expect(segment.lines).toBe(1)
          expect(segment.contained).toBe(true)
        }
        const figure = await page.locator('[data-testid="share-card-figure"]').first().evaluate((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const bounds = element.getBoundingClientRect()
          return {
            value: element.textContent,
            fontSize: getComputedStyle(element).fontSize,
            lines: new Set([...range.getClientRects()].map((fragment) => Math.round(fragment.top))).size,
            fits: range.getBoundingClientRect().left >= bounds.left && range.getBoundingClientRect().right <= bounds.right,
          }
        })
        expect(figure).toEqual({ value: '100%', fontSize: '104px', lines: 1, fits: true })
        const controls = await page.evaluate(() => {
          const view = { width: document.documentElement.clientWidth, height: window.innerHeight }
          const boxes = [...document.querySelectorAll('[role="dialog"] button, [role="dialog"] [role="radio"]')]
            .map((control) => { const box = control.getBoundingClientRect(); return { name: control.getAttribute('aria-label') ?? control.textContent, left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height } })
          const overlaps = boxes.flatMap((first, index) => boxes.slice(index + 1).filter((second) => first.left < second.right - 0.5 && second.left < first.right - 0.5 && first.top < second.bottom - 0.5 && second.top < first.bottom - 0.5).map((second) => `${first.name} / ${second.name}`))
          return { boxes, overlaps, view }
        })
        expect(controls.boxes.length).toBeGreaterThanOrEqual(5)
        expect(controls.overlaps).toEqual([])
        for (const box of controls.boxes) {
          expect(box.height, `${box.name} height`).toBeGreaterThanOrEqual(44)
          expect(box.width, `${box.name} width`).toBeGreaterThanOrEqual(44)
          expect(box.left, `${box.name} left`).toBeGreaterThanOrEqual(0)
          expect(box.right, `${box.name} right`).toBeLessThanOrEqual(controls.view.width)
          expect(box.bottom, `${box.name} bottom`).toBeLessThanOrEqual(controls.view.height)
        }
      }, { timeout: 2000 })
    } finally { await page.close() }
  })
})
