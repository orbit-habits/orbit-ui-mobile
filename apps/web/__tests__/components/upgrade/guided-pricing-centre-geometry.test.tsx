import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { createRef } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { SheetHandle } from '@/components/ui/sheet'
import { TrialExpiredDialog } from '@/components/ui/trial-expired-dialog'
import { GuidedPricingSection } from '@/components/upgrade/guided-pricing-section'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { subscriptionPlansFixtures } from '@/test-support/hermetic/mock-api/fixtures/subscription-plans'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/upgrade', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-subscription-plans', async () => {
  const pricing = await import('@orbit/shared/utils/subscription-pricing')
  return { ...pricing, useSubscriptionPlans: () => ({}) }
})

const HEIGHT = 780
const MIN_TARGET = 48
const PAUSED_FEATURES = ['trial.expired.astraCeiling', 'trial.expired.calendarSync', 'trial.expired.retrospective', 'trial.expired.proactiveAstra'] as const
const cases = ([320, 360, 384, 412] as const).flatMap((width) => (['pt-BR', 'en'] as const).map((locale) => ({ width, locale })))

function PlanQuestion() {
  const t = useTranslations()
  return (
    <div data-free-area="" className="mx-auto flex w-full flex-col p-4">
      <GuidedPricingSection
        profile={{ isTrialActive: false, aiMessagesPeriod: 'day' }} usage={{ aiMessagesUsed: 3, aiMessagesLimit: 5 }}
        plans={{ ...subscriptionPlansFixtures.brl, couponPercentOff: 23 }} isLoadingPlans={false} isPlansError={false} isOnline trialDaysLeft={null}
        checkoutLoading={null} checkoutError="" discountedAmount={(amount) => amount} onCheckout={vi.fn()} onStayFree={vi.fn()} onRetryPlans={vi.fn()} t={t}
      />
    </div>
  )
}

describe('the plan question and the trial expired dialog in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterEach(cleanup)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function openPage(width: number, height = HEIGHT, themeMode: 'light' | 'dark' = 'dark') {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
    const theme = Object.entries(resolveWebThemeVariables('orange', themeMode)).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<!DOCTYPE html><html class="${themeMode}" style="${theme}"><style>${stylesheet}</style><body>${document.body.innerHTML}</body></html>`)
    await loadAppFonts(page)
    return page
  }

  function stubViewport(width: number) {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= Number(query.match(/min-width: (\d+)px/)?.[1]), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  }

  it.each(cases)('centres the plan block, keeps each plan card inside it and fits each label on one line at $width px in $locale', async ({ width, locale }) => {
    stubViewport(width)
    const view = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}><PlanQuestion /></NextIntlClientProvider>)
    await screen.findByRole('heading', { level: 1 })
    const page = await openPage(width)
    try {
      const geometry = await page.evaluate(() => {
        const lines = (element: Element) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
          const tops = new Set<number>()
          for (let text = walker.nextNode(); text; text = walker.nextNode()) {
            const range = document.createRange()
            range.selectNodeContents(text)
            for (const rect of range.getClientRects()) tops.add(Math.round(rect.top))
          }
          return tops.size
        }
        const box = (element: Element) => { const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, height: rect.height } }
        const target = (element: Element) => {
          const after = getComputedStyle(element, '::after')
          const reach = after.content === 'none' ? 0 : Math.max(0, -parseFloat(after.top)) + Math.max(0, -parseFloat(after.bottom))
          return { ...box(element), height: element.getBoundingClientRect().height + (Number.isNaN(reach) ? 0 : reach) }
        }
        const block = document.querySelector('[data-upgrade-block]')!
        const cards = [...block.querySelectorAll('[data-option-card]')]
        const primary = document.querySelector('[data-flow-footer] button')!
        const stayFree = block.querySelector('a[href]')!
        return {
          viewport: window.innerWidth,
          pageWidth: document.documentElement.scrollWidth,
          free: box(document.querySelector('[data-free-area]')!),
          block: box(block),
          questionLines: lines(block.querySelector('h1')!),
          cards: cards.map((card) => ({ ...box(card), clipped: card.scrollWidth > card.clientWidth, nameLines: lines(card.querySelector('span > span')!) })),
          primary: { ...target(primary), lines: lines(primary) },
          footer: box(document.querySelector('[data-flow-footer]')!),
          stayFree: { ...target(stayFree), lines: lines(stayFree) },
        }
      })
      const evidence = JSON.stringify(geometry)
      expect(geometry.pageWidth, evidence).toBeLessThanOrEqual(geometry.viewport)
      expect(Math.abs((geometry.block.left + geometry.block.right) / 2 - (geometry.free.left + geometry.free.right) / 2), evidence).toBeLessThanOrEqual(1)
      expect(Math.abs((geometry.block.left + geometry.block.right) / 2 - geometry.viewport / 2), evidence).toBeLessThanOrEqual(1)
      expect(geometry.questionLines, evidence).toBeLessThanOrEqual(2)
      expect(geometry.cards, evidence).toHaveLength(2)
      for (const card of geometry.cards) {
        expect(card.clipped, evidence).toBe(false)
        expect(card.left, evidence).toBeGreaterThanOrEqual(geometry.block.left - 0.5)
        expect(card.right, evidence).toBeLessThanOrEqual(geometry.block.right + 0.5)
        expect(card.height, evidence).toBeGreaterThanOrEqual(MIN_TARGET)
        expect(card.nameLines, evidence).toBe(1)
      }
      expect(geometry.primary.lines, evidence).toBe(1)
      expect(geometry.primary.height, evidence).toBeGreaterThanOrEqual(MIN_TARGET)
      expect(Math.abs((geometry.primary.right - geometry.primary.left) - (geometry.footer.right - geometry.footer.left)), evidence).toBeLessThanOrEqual(1)
      expect(geometry.stayFree.lines, evidence).toBe(1)
      expect(geometry.stayFree.height, evidence).toBeGreaterThanOrEqual(MIN_TARGET)
    } finally { await page.close(); view.unmount(); vi.unstubAllGlobals() }
  })

  it.each(['pt-BR', 'en'] as const)('pins the primary action to the bottom while the block scrolls, and never covers the last plan card, at 375 x 667 in %s', async (locale) => {
    stubViewport(375)
    const view = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}><PlanQuestion /></NextIntlClientProvider>)
    await screen.findByRole('heading', { level: 1 })
    const page = await openPage(375, 667)
    try {
      const geometry = await page.evaluate(() => {
        const footer = document.querySelector('[data-flow-footer]')!
        const cards = [...document.querySelectorAll('[data-upgrade-block] [data-option-card]')]
        const lastCard = cards.at(-1)!
        const scroller = document.scrollingElement!
        const read = (top: number) => {
          window.scrollTo(0, top)
          const footerBox = footer.getBoundingClientRect()
          return { scrollTop: scroller.scrollTop, footerTop: footerBox.top, footerBottom: footerBox.bottom, lastCardBottom: lastCard.getBoundingClientRect().bottom }
        }
        const end = scroller.scrollHeight - window.innerHeight
        return { viewport: window.innerHeight, end, start: read(0), middle: read(Math.round(end / 2)), last: read(end), inBlock: document.querySelector('[data-upgrade-block] [data-flow-primary]') !== null }
      })
      const evidence = JSON.stringify(geometry)
      expect(geometry.inBlock, evidence).toBe(false)
      expect(geometry.end, evidence).toBeGreaterThan(0)
      expect(Math.abs(geometry.start.footerBottom - geometry.viewport), evidence).toBeLessThanOrEqual(1)
      expect(Math.abs(geometry.middle.footerBottom - geometry.viewport), evidence).toBeLessThanOrEqual(1)
      expect(geometry.middle.scrollTop, evidence).toBeGreaterThan(0)
      expect(geometry.last.footerBottom, evidence).toBeLessThanOrEqual(geometry.viewport + 1)
      expect(geometry.last.lastCardBottom, evidence).toBeLessThanOrEqual(geometry.last.footerTop)
    } finally { await page.close(); view.unmount(); vi.unstubAllGlobals() }
  })

  it.each([[412, false, true], [639, false, true], [640, true, true], [767, true, true], [768, true, false], [1023, true, false]] as const)(
    'lays out the plan cards, the interval control and the pinned action at %i px (side by side: %s, spanning action: %s)', async (width, sideBySide, spans) => {
      stubViewport(width)
      const view = render(<NextIntlClientProvider locale="en" messages={en}><PlanQuestion /></NextIntlClientProvider>)
      await screen.findByRole('heading', { level: 1 })
      const page = await openPage(width)
      try {
        const geometry = await page.evaluate(() => {
          const box = (element: Element) => { const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height } }
          const [yearly, monthly] = [...document.querySelectorAll('[data-upgrade-block] [data-option-card]')].map(box)
          const interval = document.querySelector('[data-upgrade-block] [data-segmented-control]')
          const footer = document.querySelector('[data-flow-footer]')!
          return { yearly, monthly, block: box(document.querySelector('[data-upgrade-block]')!), interval: interval ? box(interval) : null, footer: box(footer), primary: box(footer.querySelector('button')!) }
        })
        const evidence = JSON.stringify(geometry)
        const { yearly, monthly, block, interval, footer, primary } = geometry
        if (sideBySide) {
          expect(Math.abs(monthly!.top - yearly!.top), evidence).toBeLessThanOrEqual(1)
          expect(monthly!.left, evidence).toBeGreaterThan(yearly!.right)
          expect(Math.abs(monthly!.width - yearly!.width), evidence).toBeLessThanOrEqual(1)
          expect(monthly!.height, evidence).toBeLessThan(yearly!.height)
          expect(interval!.width, evidence).toBeLessThanOrEqual(320)
        } else {
          expect(monthly!.top, evidence).toBeGreaterThanOrEqual(yearly!.bottom)
          expect(Math.abs(yearly!.width - block.width), evidence).toBeLessThanOrEqual(1)
          expect(Math.abs(interval!.width - block.width), evidence).toBeLessThanOrEqual(1)
        }
        if (spans) expect(Math.abs(primary.width - footer.width), evidence).toBeLessThanOrEqual(1)
        else {
          expect(primary.width, evidence).toBeLessThan(footer.width)
          expect(primary.width, evidence).toBeLessThanOrEqual(360)
          expect(Math.abs((primary.left + primary.right) / 2 - (footer.left + footer.right) / 2), evidence).toBeLessThanOrEqual(1)
        }
      } finally { await page.close(); view.unmount(); vi.unstubAllGlobals() }
    })

  const dialogCases = [
    ...cases.map(({ width, locale }) => ({ width, locale, themeMode: 'dark' as const })),
    ...(['light', 'dark'] as const).flatMap((themeMode) => (['pt-BR', 'en'] as const).map((locale) => ({ width: 375, locale, themeMode }))),
  ]

  it.each(dialogCases)('centres the trial expired dialog on both axes, spans the primary action across the action row and centres Stay free below it at $width px in $locale ($themeMode)', async ({ width, locale, themeMode }) => {
    stubViewport(width)
    const view = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}>
      <TrialExpiredDialog sheetRef={createRef<SheetHandle>()} pausedFeatures={PAUSED_FEATURES} savingsPercent={41} onSeePlans={vi.fn()} onContinueFree={vi.fn()} onClose={vi.fn()} />
    </NextIntlClientProvider>)
    await screen.findByRole('dialog')
    const page = await openPage(width, HEIGHT, themeMode)
    try {
      const geometry = await page.evaluate(() => {
        const lines = (element: Element) => {
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
          const tops = new Set<number>()
          for (let text = walker.nextNode(); text; text = walker.nextNode()) {
            const range = document.createRange()
            range.selectNodeContents(text)
            for (const rect of range.getClientRects()) tops.add(Math.round(rect.top))
          }
          return tops.size
        }
        const box = (element: Element) => {
          const rect = element.getBoundingClientRect()
          return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width }
        }
        const panel = box(document.querySelector('.orbit-sheet-panel[data-centred="true"]')!)
        const actionRow = box(document.querySelector('[data-trial-expired-dialog] [data-slot="action-row"]')!)
        const buttons = [...document.querySelectorAll('[data-trial-expired-dialog] button')]
        return {
          panel,
          actionRow,
          actions: buttons.map(box),
          viewport: { width: window.innerWidth, height: window.innerHeight },
          actionLines: buttons.map(lines),
        }
      })
      const evidence = JSON.stringify(geometry)
      const [primary, secondary] = geometry.actions
      expect(geometry.panel.bottom - geometry.panel.top, evidence).toBeGreaterThan(MIN_TARGET * 2)
      expect(Math.abs((geometry.panel.top + geometry.panel.bottom) / 2 - geometry.viewport.height / 2), evidence).toBeLessThanOrEqual(1)
      expect(Math.abs((geometry.panel.left + geometry.panel.right) / 2 - geometry.viewport.width / 2), evidence).toBeLessThanOrEqual(1)
      expect(geometry.actionLines, evidence).toEqual([1, 1])
      expect(Math.abs(primary!.width - geometry.actionRow.width), evidence).toBeLessThanOrEqual(1)
      expect(Math.abs(primary!.left - geometry.actionRow.left), evidence).toBeLessThanOrEqual(1)
      expect(secondary!.width, evidence).toBeLessThan(geometry.actionRow.width)
      expect(Math.abs((secondary!.left + secondary!.right) / 2 - (geometry.actionRow.left + geometry.actionRow.right) / 2), evidence).toBeLessThanOrEqual(1)
      expect(Math.abs(secondary!.top - primary!.bottom - 12), evidence).toBeLessThanOrEqual(1)
    } finally { await page.close(); view.unmount(); vi.unstubAllGlobals() }
  })
})
