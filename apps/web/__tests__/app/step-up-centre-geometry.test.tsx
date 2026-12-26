import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createLocaleDateFormatters } from '@orbit/shared/hooks'
import type { GuidedStepUpState } from '@orbit/shared/utils'
import { GuidedStepUp } from '@/app/step-up/guided-step-up'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { FLOW_LOCALES, compileAppStylesheet, stubViewportMedia } from '@/__tests__/support/flow-layout'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { resolveWebThemeVariables } from '@/lib/theme-dom'

vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/components/ui/update-available-banner', () => ({ UpdateAvailableBanner: () => null }))

const noop = () => {}
const challenge = { kind: 'challenge', checking: false, code: '', codeFocusRequest: undefined, cooldownSeconds: 42, email: 'ada.lovelace@example.com', expired: false, onCancel: noop, onCodeChange: noop, onConfirm: noop, onResend: noop, requestError: null, requesting: false } as const
const states: Record<string, GuidedStepUpState> = {
  'code question': challenge,
  'code question with the resend action': { ...challenge, cooldownSeconds: 0 },
  'expired code': { ...challenge, expired: true },
  'attempts ran out': { kind: 'exhausted', backLabel: 'Voltar', lockSeconds: 754, onBack: noop },
}
function closes(locale: string): GuidedStepUpState {
  return { kind: 'success', scheduledAt: '2026-09-24T03:00:00Z', deletionDate: createLocaleDateFormatters(locale).displayDate('2026-09-24T03:00:00Z'), showProNotice: true, onSignOut: noop }
}
const WINDOWS = [{ width: 320, height: 640 }, { width: 360, height: 640 }, { width: 1280, height: 800 }] as const
const cases = WINDOWS.flatMap((window) => FLOW_LOCALES.flatMap((locale) => [...Object.keys(states), 'account closes'].map((state) => ({ ...window, locale, state }))))

interface Box { name: string; left: number; right: number; top: number; bottom: number }

describe('the guided step-up sentence page in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => { stylesheet = await compileAppStylesheet() }, 30_000)
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  function markup(width: number, locale: string, state: GuidedStepUpState) {
    stubViewportMedia(width)
    const copy = locale === 'en' ? en as typeof ptBR : ptBR
    const view = render(<NextIntlClientProvider locale={locale} messages={copy} timeZone="UTC"><QueryClientProvider client={new QueryClient()}><GuidedStepUp operation="delete" state={state} /></QueryClientProvider></NextIntlClientProvider>)
    const html = view.container.innerHTML
    view.unmount()
    return html
  }

  async function measure(width: number, height: number, html: string) {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body style="margin:0"><div class="flex h-dvh flex-col">${html}</div></body></html>`)
      await loadAppFonts(page)
      return await page.evaluate(() => {
        const box = (name: string, element: Element): Box => { const rect = element.getBoundingClientRect(); return { name, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } }
        const boxes: Box[] = []
        const words = document.querySelector('[data-screen="moment"] .k-ask')
        if (words) boxes.push(box('words', words))
        const fields = [...document.querySelectorAll('input')].map((input) => input.getBoundingClientRect())
        if (fields.length) boxes.push({ name: 'code field', left: Math.min(...fields.map((r) => r.left)), right: Math.max(...fields.map((r) => r.right)), top: Math.min(...fields.map((r) => r.top)), bottom: Math.max(...fields.map((r) => r.bottom)) })
        for (const note of document.querySelectorAll('.k-body > p')) boxes.push(box(`note "${note.textContent.trim().slice(0, 24)}"`, note))
        for (const button of document.querySelectorAll('button')) if (button.textContent.trim()) boxes.push(box(`button "${button.textContent.trim()}"`, button))
        return { boxes, scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, buttonLines: [...document.querySelectorAll('button')].filter((b) => b.textContent.trim()).map((b) => ({ label: b.textContent.trim(), tall: b.getBoundingClientRect().height > 64 })) }
      })
    } finally { await page.close() }
  }

  it.each(cases)('keeps the words, the code field and the buttons inside the window and apart at $width by $height in $locale ($state)', async ({ width, height, locale, state }) => {
    const layout = await measure(width, height, markup(width, locale, states[state] ?? closes(locale)))
    const note = JSON.stringify(layout.boxes)
    expect(layout.boxes.some((part) => part.name === 'words'), 'the words are drawn').toBe(true)
    expect(layout.boxes.some((part) => part.name.startsWith('button')), 'a button is drawn').toBe(true)
    expect(layout.scrollWidth, 'no sideways scroll').toBeLessThanOrEqual(layout.innerWidth)
    for (const part of layout.boxes) {
      expect(part.left, `${part.name} inside at the left: ${note}`).toBeGreaterThanOrEqual(0)
      expect(part.right, `${part.name} inside at the right: ${note}`).toBeLessThanOrEqual(width)
      expect(part.top, `${part.name} inside at the top: ${note}`).toBeGreaterThanOrEqual(0)
      expect(part.bottom, `${part.name} inside at the bottom: ${note}`).toBeLessThanOrEqual(height)
    }
    for (const [index, first] of layout.boxes.entries()) {
      for (const second of layout.boxes.slice(index + 1)) {
        const apart = first.right <= second.left + 0.5 || second.right <= first.left + 0.5 || first.bottom <= second.top + 0.5 || second.bottom <= first.top + 0.5
        expect(apart, `${first.name} is covered by ${second.name}: ${note}`).toBe(true)
      }
    }
    for (const button of layout.buttonLines) expect(button.tall, `${button.label} holds its words on one or two lines`).toBe(false)
  }, 60_000)

  it('fills the viewport inside the one main landmark of the real full flow shell at 360 px', async () => {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 360, height: 640 } })
    try {
      await page.setContent(`<!DOCTYPE html><html class="dark"><style>${stylesheet}</style><body style="margin:0">${markup(360, 'pt-BR', challenge)}</body></html>`)
      const geometry = await page.evaluate(() => {
        const surface = document.querySelector('main > [data-guided-step-up]')!.getBoundingClientRect()
        return { landmarks: document.querySelectorAll('main').length, top: surface.top, height: surface.height, viewport: window.innerHeight }
      })
      expect(geometry.landmarks, JSON.stringify(geometry)).toBe(1)
      expect(geometry.top, JSON.stringify(geometry)).toBe(0)
      expect(geometry.height, JSON.stringify(geometry)).toBe(geometry.viewport)
    } finally { await page.close() }
  }, 60_000)
})
