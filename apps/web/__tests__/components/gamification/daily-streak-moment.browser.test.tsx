import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { CelebrationPanel } from '@/components/gamification/celebration-panel'
import { useUIStore } from '@/stores/ui-store'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { measureMomentWindow, windowProblems, NO_WINDOW_PROBLEMS } from '@/__tests__/support/moment-window'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const cases = (['en', 'pt-BR'] as const).flatMap((locale) => [1, 10, 100, 1000].map((streak) => ({ locale, streak })))

describe('daily streak moment geometry in Chromium', () => {
  let browser: Browser
  let browserLaunch: BrowserLaunch | undefined
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('keeps the figure, the words and the way out inside the window for $streak in $locale, including 200% text', async ({ locale, streak }) => {
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [] })
    useUIStore.getState().enqueueCelebration('daily-streak', { streak })
    const messages = locale === 'en' ? en : ptBR
    const { container, unmount } = render(<NextIntlClientProvider locale={locale} messages={messages}><CelebrationPanel /></NextIntlClientProvider>)
    await waitForLazyContent()
    const markup = container.innerHTML
    unmount()
    const page = await browser.newPage()
    try {
      for (const mode of ['light', 'dark'] as const) {
        for (const { width, height, insets } of [
          { width: 320, height: 568, insets: { top: 0, bottom: 0, left: 0, right: 0 } },
          { width: 360, height: 640, insets: { top: 0, bottom: 0, left: 0, right: 0 } },
          { width: 412, height: 915, insets: { top: 24, bottom: 34, left: 0, right: 0 } },
          { width: 1440, height: 900, insets: { top: 0, bottom: 0, left: 0, right: 0 } },
        ]) {
          for (const scale of [1, 2]) {
            await page.setViewportSize({ width, height })
            const session = await page.context().newCDPSession(page)
            await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
            const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value};`).join('')
            await page.setContent(`<style>${stylesheet}:root{${variables}font-size:${scale * 100}%}body{margin:0}</style>${markup}`)
            await loadAppFonts(page)
            await page.evaluate(() => { for (const animation of document.getAnimations()) animation.finish() })
            const measured = await measureMomentWindow(page, insets)
            const context = JSON.stringify({ mode, width, height, scale })
            expect(windowProblems(measured), context).toEqual(NO_WINDOW_PROBLEMS)
            const figure = await page.locator('[data-scene="huge"]').evaluate((node) => ({ text: node.textContent, hidden: node.getAttribute('aria-hidden'), size: Number.parseFloat(getComputedStyle(node).fontSize) }))
            expect(figure, context).toMatchObject({ text: String(streak), hidden: 'true' })
            expect(figure.size, context).toBeGreaterThanOrEqual(80)
            const heard = (await page.locator('[data-daily-streak-moment]').getAttribute('aria-label')) ?? ''
            expect([String(streak), new Intl.NumberFormat(locale).format(streak)].some((digits) => heard.includes(digits)), `${context} the count is heard once: ${heard}`).toBe(true)
            expect(await page.locator('h1').count(), context).toBe(1)
            expect(await page.getByRole('button', { name: messages.celebration.close }).count(), context).toBe(1)
          }
        }
      }
    } finally { await page.close() }
  })
})
