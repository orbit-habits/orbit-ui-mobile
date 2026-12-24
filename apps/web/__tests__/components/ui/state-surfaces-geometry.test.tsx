import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { ErrorState } from '@/components/ui/error-state'
import { FailureScreen } from '@/components/ui/failure-screen'
import NotFound from '@/app/not-found'
import { PillButton } from '@/components/ui/pill-button'
import { ThrottleScreen } from '@/components/ui/throttle-screen'
import { DESTINATION_MAIN_CLASS_NAME } from '@/components/shell/destination-shell'
import { useThrottleStore } from '@/stores/throttle-store'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }))

const SIDE_MARGIN = 16
const HEADER_HEIGHT = 60
const TAB_BAR_HEIGHT = 80

function throttled() {
  return { data: { status: 429, retryAfterUtc: new Date(Date.now() + 60_000).toISOString() } }
}

function InShell({ children }: Readonly<{ children: ReactElement }>) {
  return <div className="flex h-dvh flex-col" style={{ ['--shell-scroller-end' as string]: '0px' }}>
    <div data-free-top="" style={{ height: HEADER_HEIGHT, flexShrink: 0 }} />
    <div data-shell-scroller="" className="flex min-h-0 flex-1 flex-col overflow-y-auto"><div className={DESTINATION_MAIN_CLASS_NAME}>{children}</div></div>
    <nav data-free-bottom="" style={{ height: TAB_BAR_HEIGHT, flexShrink: 0 }} />
  </div>
}

const surfaces: { name: string; block: string; element: () => ReactElement }[] = [
  { name: 'full-surface error', block: '[data-error-state]', element: () => <InShell><ErrorState fullSurface message={ptBr.progressScreen.error} action={<PillButton variant="ghost">{ptBr.progressScreen.retry}</PillButton>} /></InShell> },
  { name: 'error', block: '.k-speech', element: () => <InShell><FailureScreen error={new Error('boom')} retry={vi.fn()} /></InShell> },
  { name: 'failure', block: '.k-speech', element: () => <main className="flex min-h-dvh flex-col pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]"><FailureScreen error={new Error('boom')} retry={vi.fn()} /></main> },
  { name: 'not found', block: '.k-speech', element: () => <NotFound /> },
  { name: 'throttle', block: '.k-speech', element: () => <ThrottleScreen /> },
]

const cases = surfaces.flatMap((surface) => [320, 360, 384, 412].map((width) => ({ ...surface, width })))

describe('state surfaces in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    if (!('showModal' in HTMLDialogElement.prototype)) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.setAttribute('open', '') } })
  })
  afterEach(() => { cleanup(); useThrottleStore.getState().clear(); vi.unstubAllGlobals() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('keeps the $name sentence and its way inside its free area and 16px from both sides at $width px', async ({ name, block, element, width }) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= Number(query.match(/min-width: (\d+)px/)?.[1] ?? Infinity), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    if (name === 'throttle') useThrottleStore.getState().show(429, throttled().data)
    const view = render(<NextIntlClientProvider locale="pt-BR" messages={ptBr} timeZone="UTC">{element()}</NextIntlClientProvider>)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 915 } })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body>${view.container.innerHTML}</body></html>`)
      const geometry = await page.evaluate((selector) => {
        const dialog = document.querySelector('dialog')
        if (dialog && !dialog.open) dialog.showModal()
        const top = document.querySelector('[data-free-top]')?.getBoundingClientRect().bottom ?? 0
        const bottom = document.querySelector('[data-free-bottom]')?.getBoundingClientRect().top ?? window.innerHeight
        const owner = document.querySelector(selector)!
        const box = owner.getBoundingClientRect()
        const words = { left: Infinity, right: -Infinity }
        const walker = document.createTreeWalker(owner, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          for (const rect of range.getClientRects()) { words.left = Math.min(words.left, rect.left); words.right = Math.max(words.right, rect.right) }
        }
        const ways = [...owner.querySelectorAll('button, a[href]')].map((control) => control.getBoundingClientRect())
        return { free: { top, bottom }, block: { top: box.top, bottom: box.bottom, left: words.left, right: words.right }, ways: ways.map((way) => ({ top: way.top, bottom: way.bottom, left: way.left, right: way.right })) }
      }, block)
      const note = JSON.stringify(geometry)
      expect(geometry.block.top, note).toBeGreaterThanOrEqual(geometry.free.top - 0.5)
      expect(geometry.block.bottom, note).toBeLessThanOrEqual(geometry.free.bottom + 0.5)
      expect(geometry.block.left, note).toBeGreaterThanOrEqual(SIDE_MARGIN - 0.5)
      expect(geometry.block.right, note).toBeLessThanOrEqual(width - SIDE_MARGIN + 0.5)
      for (const way of geometry.ways) {
        expect(way.top, note).toBeGreaterThanOrEqual(geometry.free.top - 0.5)
        expect(way.bottom, note).toBeLessThanOrEqual(geometry.free.bottom + 0.5)
      }
    } finally { await page.close(); view.unmount() }
  })
})
