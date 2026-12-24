import { createChatThreadScroll } from '@orbit/shared/hooks'
import { appStyleSource } from '@/__tests__/support/app-style-source'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { createRef } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { AstraConversation } from '@/components/chat/conversation'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-conversation-history', () => ({
  useConversationHistory: () => ({
    failed: null, confirmationOpen: false, requestDelete: vi.fn(), cancelDelete: vi.fn(),
    confirmDelete: vi.fn(), loadEarlier: vi.fn(), retry: vi.fn(),
  }),
}))
vi.mock('@/components/shell/composer', () => ({
  Composer: () => <div style={{ height: 128 }} data-testid="pinned-composer" />,
}))

type ChatController = Parameters<typeof AstraConversation>[0]['chat']

function emptyChat(): ChatController {
  return {
    threadScroll: createChatThreadScroll(), scrollToBottom: vi.fn(), chatContainerRef: createRef<HTMLDivElement>(),
    messages: [], activeSteps: [], showSuggestions: true,
    isTyping: false, streamingMessageId: null, canShowFollowUps: false,
    sendMessage: vi.fn(), isOnline: true, sendError: null,
    canRetryLastSend: false, composerProps: { suggestions: [] },
  } as unknown as ChatController
}

const VIEWPORTS = [
  { width: 320, height: 600 },
  { width: 1024, height: 600 },
  { width: 1024, height: 915 },
]

const CASES = VIEWPORTS.flatMap((viewport) => (['en', 'pt-BR'] as const)
  .map((locale) => ({ ...viewport, locale })))

describe('Empty conversation geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string

  registerChromeLaunchHook(beforeAll, async (launch) => {
    browserLaunch = launch
    browser = await launch
  })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    const compiled = await postcss([tailwind()]).process(appStyleSource(source), { from: source })
    stylesheet = compiled.css
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function open(width: number, height: number, locale: 'en' | 'pt-BR') {
    const messages = locale === 'en' ? en : pt
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= Number(query.match(/min-width: (\d+)px/)?.[1] ?? Infinity), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const { container } = render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <div style={{ width: Math.min(width, 740), height, marginInline: 'auto' }}><AstraConversation chat={emptyChat()} /></div>
      </NextIntlClientProvider>,
    )
    const page = await browser.newPage({ viewport: { width, height } })
    const variables = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<html class="dark" style="${variables}"><style>${stylesheet}</style><body>${container.innerHTML}</body></html>`)
    await loadAppFonts(page)
    return { page, messages }
  }

  it.each(CASES)('keeps the title, the line and the desk whole, with no box or lost control, at $width by $height in $locale', async ({ width, height, locale }) => {
    const { page, messages } = await open(width, height, locale)
    try {
      const lines = await page.locator('.cv-ask h1 [data-scene="title-line"]').evaluateAll(spans => spans.map(span => ({
        text: span.textContent, rects: span.getClientRects().length, clipped: span.scrollWidth > span.clientWidth + 1, right: span.getBoundingClientRect().right,
      })))
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) expect(line, 'a title line breaks only between words').toMatchObject({ rects: 1, clipped: false })
      for (const line of lines) expect(line.right).toBeLessThanOrEqual(width)
      expect(await page.locator('.cv-ask').getByRole('button').count()).toBe(0)
      const options = (await page.getByRole('button', { name: messages.common.options }).boundingBox())!
      expect(options.width).toBeGreaterThanOrEqual(44)
      expect(options.height).toBeGreaterThanOrEqual(44)
      expect(options.x + options.width).toBeLessThanOrEqual(width)
      const geometry = await page.evaluate((disclosure) => {
        const root = document.querySelector<HTMLElement>('.cv')!
        const ask = root.querySelector<HTMLElement>('.cv-ask')!
        const title = ask.querySelector('h1')!.getBoundingClientRect()
        const disclaimer = Array.from(ask.querySelectorAll('p')).find((paragraph) => paragraph.textContent === disclosure)!.getBoundingClientRect()
        const sky = root.querySelector('.cv-sky')!.getBoundingClientRect()
        const top = root.querySelector('.k-top')!.getBoundingClientRect()
        const margin = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--screen-margin'))
        const askBox = ask.getBoundingClientRect()
        const askStyle = getComputedStyle(ask)
        return {
          topBottom: top.bottom, sky: { top: sky.top, bottom: sky.bottom, height: sky.height },
          titleTop: title.top, titleLeft: title.left, titleRight: title.right, disclaimerLeft: disclaimer.left, disclaimerBottom: disclaimer.bottom,
          askLeft: askBox.left, askWidth: askBox.width, margin,
          fill: askStyle.backgroundColor, border: askStyle.borderTopWidth, shadow: askStyle.boxShadow,
          composerTop: document.querySelector('[data-testid="pinned-composer"]')!.getBoundingClientRect().top,
          rootBottom: root.getBoundingClientRect().bottom, deskBottom: root.querySelector('.cv-desk-in')!.getBoundingClientRect().bottom, sideways: document.documentElement.scrollWidth,
        }
      }, messages.aiDisclosure.notMedicalAdvice)
      const detail = JSON.stringify(geometry)
      expect(geometry.sky.top, detail).toBeGreaterThanOrEqual(geometry.topBottom - 0.5)
      expect(geometry.sky.height, detail).toBeGreaterThanOrEqual(84)
      expect(geometry.sky.bottom, detail).toBeLessThanOrEqual(geometry.titleTop + 0.5)
      expect(geometry.disclaimerBottom, detail).toBeLessThanOrEqual(geometry.composerTop)
      expect(geometry.deskBottom, detail).toBeLessThanOrEqual(geometry.rootBottom)
      expect(geometry.disclaimerLeft, detail).toBeCloseTo(geometry.titleLeft, 0)
      expect(geometry.titleLeft - geometry.askLeft, detail).toBeCloseTo(geometry.margin, 0)
      expect(geometry.titleRight, detail).toBeLessThanOrEqual(width)
      expect(geometry).toMatchObject({ fill: 'rgba(0, 0, 0, 0)', border: '0px', shadow: 'none' })
      expect(geometry.askWidth, detail).toBeLessThanOrEqual(660)
      expect(geometry.sideways, detail).toBe(width)
    } finally {
      await page.close()
    }
  })

  it.each([320, 1024].flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale }))))('leaves a sky above the words for Orbit, and no words over it, at $width in $locale', async ({ width, locale }) => {
    const { page } = await open(width, 600, locale)
    try {
      const geometry = await page.evaluate(() => {
        const sky = document.querySelector('.cv-sky')!.getBoundingClientRect()
        const top = document.querySelector('.k-top')!.getBoundingClientRect()
        const title = document.querySelector('.cv-ask h1')!.getBoundingClientRect()
        const scene = document.querySelector('[data-scene="title"]')
        return { skyTop: sky.top, skyBottom: sky.bottom, skyHeight: sky.height, topBottom: top.bottom, titleTop: title.top, titled: scene !== null }
      })
      expect(geometry.skyTop).toBeGreaterThanOrEqual(geometry.topBottom - 0.5)
      expect(geometry.skyHeight).toBeGreaterThanOrEqual(84)
      expect(geometry.skyBottom).toBeLessThanOrEqual(geometry.titleTop)
      expect(geometry.titled).toBe(true)
    } finally {
      await page.close()
    }
  })
})
