import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { ORBIT_MASCOT_BOX_HEIGHT, ORBIT_MASCOT_BOX_WIDTH } from '@orbit/shared/contracts/brand'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { HabitListAllDone } from '@/components/habits/habit-list/empty-state'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

describe('Hoje completion text and action geometry', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async next => { launch = next; browser = await next })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it.each([320, 360, 384, 412, 740, 1024, 1440].flatMap(width => ['en', 'pt-BR'].flatMap(locale =>
    (['reduce', 'no-preference'] as const).map(reducedMotion => ({ width, locale, reducedMotion })))))(
    'centres the finish state at $width in $locale with $reducedMotion motion', async ({ width, locale, reducedMotion }) => {
      enableTestFlags('orbit_guided_flows')
      const messages = locale === 'en' ? en : pt
      const size = width >= 1024 ? 128 : 96
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1024px)' && width >= 1024, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
      const { container } = render(<NextIntlClientProvider locale={locale} messages={messages}>
        <HabitListAllDone onSeeUpcoming={vi.fn()} />
      </NextIntlClientProvider>)
      const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion })
      try {
        await page.setContent(`<style>${stylesheet}</style><main style="max-width:740px;margin:auto;padding:16px">${container.innerHTML}</main>`)
        await loadAppFonts(page)
        const geometry = await page.evaluate(() => {
          const [title, hint] = document.querySelectorAll('p')
          const action = document.querySelector('button')!.getBoundingClientRect()
          const finish = document.querySelector('[data-testid="habit-list-all-done"]')!.getBoundingClientRect()
          const logo = document.querySelector<SVGSVGElement>('[data-asset="orbit-mascot"]')
          const mark = logo?.getBoundingClientRect()
          const carrier = document.querySelector('[data-testid="completed-day-mark"]')?.getBoundingClientRect()
          const text = [title!, hint!, document.querySelector('button')!].map(element => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
            const rects: DOMRect[] = []
            while (walker.nextNode()) {
              const range = document.createRange()
              range.selectNodeContents(walker.currentNode)
              rects.push(...[...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0))
            }
            return { lines: new Set(rects.map(rect => rect.top)).size,
              left: Math.min(...rects.map(rect => rect.left)), right: Math.max(...rects.map(rect => rect.right)) }
          })
          return { markCentreY: mark && mark.top + mark.height / 2, carrierCentreY: carrier && carrier.top + carrier.height / 2, mascotState: logo?.getAttribute('data-orbit-state'),
            circlesOutsideMascot: [...document.querySelectorAll('circle')].filter(circle => !circle.closest('[data-asset="orbit-mascot"]')).length,
            markGap: carrier && title!.getBoundingClientRect().top - carrier.bottom,
            textGap: hint!.getBoundingClientRect().top - title!.getBoundingClientRect().bottom,
            actionGap: action.top - hint!.getBoundingClientRect().bottom,
            finish: { left: finish.left, right: finish.right, centre: finish.left + finish.width / 2 },
            mark: mark && { width: mark.width, height: mark.height, centre: mark.left + mark.width / 2 },
            carrier: carrier && { width: carrier.width, height: carrier.height, centre: carrier.left + carrier.width / 2 },
            actionCentre: action.left + action.width / 2, text,
            animations: document.getAnimations().length }
        })
        expect(geometry.mascotState).toBe('feliz')
        expect(geometry.circlesOutsideMascot).toBe(0)
        expect(geometry.markGap).toBe(24)
        expect(geometry.mark!.width).toBe(size)
        expect(geometry.mark!.height).toBeCloseTo((size * ORBIT_MASCOT_BOX_HEIGHT) / ORBIT_MASCOT_BOX_WIDTH, 1)
        expect(geometry.carrier!.width).toBe(size)
        expect(geometry.carrier!.height).toBeCloseTo(geometry.mark!.height, 2)
        expect(geometry.mark!.centre).toBeCloseTo(geometry.carrier!.centre, 2)
        expect(geometry.markCentreY!).toBeCloseTo(geometry.carrierCentreY!, 2)
        expect(geometry.mark!.centre).toBeCloseTo(geometry.finish.centre, 0)
        expect(geometry.carrier!.centre).toBeCloseTo(geometry.finish.centre, 0)
        expect(geometry.actionCentre).toBeCloseTo(geometry.finish.centre, 0)
        const besideButtons = width < 1024
        for (const [index, text] of geometry.text.entries()) {
          const hintBesideButtons = besideButtons && index === 1
          expect(text.lines).toBeLessThanOrEqual(hintBesideButtons ? 3 : 1)
          if (hintBesideButtons) {
            expect(text.left).toBeGreaterThanOrEqual(geometry.finish.left + 60)
            expect(text.right).toBeLessThanOrEqual(geometry.finish.right - 60)
          }
          expect(text.left).toBeGreaterThanOrEqual(geometry.finish.left + 24)
          expect(text.right).toBeLessThanOrEqual(geometry.finish.right - 24)
        }
        expect(geometry.animations).toBe(0)
        expect(geometry.textGap).toBe(8)
        expect(geometry.actionGap).toBeGreaterThanOrEqual(24)
      } finally { await page.close() }
    },
  )
})
