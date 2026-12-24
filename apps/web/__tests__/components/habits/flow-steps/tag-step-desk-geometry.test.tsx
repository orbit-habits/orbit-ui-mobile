import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { resetTagStepState, tagStepState, TagStepHarness } from './tag-step-harness'

const HEIGHT = 915
const cases = ([320, 360, 384, 412] as const).flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale })))

describe('tag step desk in Chromium', () => {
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

  it.each(cases)('holds the desk flush at the bottom, across the window, with every control inside it at $width px in $locale', async ({ width, locale }) => {
    resetTagStepState()
    tagStepState.locale = locale
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion') || width >= Number(query.match(/min-width: (\d+)px/)?.[1]),
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }))
    const view = render(<TagStepHarness onContinue={vi.fn()} />)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: HEIGHT } })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><style>*{animation:none!important;transition:none!important}</style><body><div class="flex h-dvh flex-col">${view.container.innerHTML}</div></body></html>`)
      await loadAppFonts(page)
      const geometry = await page.evaluate(() => {
        const desk = document.querySelector('[data-scene="desk"]')!.getBoundingClientRect()
        const controls = [...document.querySelectorAll('[data-scene="desk"] :is(button, input)')].map((node) => node.getBoundingClientRect()).filter((box) => box.width > 0)
        return { desk: { left: desk.left, right: desk.right, top: desk.top, bottom: desk.bottom }, outside: controls.filter((box) => box.left < 0 || box.right > innerWidth).length, controls: controls.length, sideways: document.documentElement.scrollWidth - innerWidth, height: innerHeight }
      })
      expect(Math.abs(geometry.desk.left), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
      expect(Math.abs(geometry.desk.right - width), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
      expect(Math.abs(geometry.desk.bottom - geometry.height), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
      expect(geometry.desk.top, 'the sentence keeps its room above the desk').toBeGreaterThan(geometry.height * 0.25)
      expect(geometry.controls, JSON.stringify(geometry)).toBeGreaterThan(2)
      expect(geometry.outside, JSON.stringify(geometry)).toBe(0)
      expect(geometry.sideways, JSON.stringify(geometry)).toBeLessThanOrEqual(0)
    } finally { await page.close(); view.unmount(); vi.unstubAllGlobals() }
  })
})
