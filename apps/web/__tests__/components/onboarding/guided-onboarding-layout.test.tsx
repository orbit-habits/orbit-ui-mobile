import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Page } from 'playwright-core'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { resolveWebThemeVariables } from '@/lib/theme-dom'

vi.mock('next/navigation', async (importOriginal) => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC', aiMessagesLimit: 5, aiMessagesUsed: 0 }, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-onboarding-suggestion', () => ({ useOnboardingSuggestion: () => ({ available: false, mutateAsync: vi.fn(), verification: null, cancel: vi.fn() }) }))
vi.mock('@/hooks/use-push-notification-preferences', () => ({ usePushNotificationPreferences: () => ({ supported: true, permission: 'default' }), subscribeToPushNotifications: vi.fn(), requestWebPushPermission: vi.fn() }))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))

import { OnboardingActionsProvider, type OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const LOCALES = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const
const WIDTHS = [320, 360, 384, 412] as const
const HEIGHTS = [667, 844] as const
const actions = { createHabit: vi.fn(), updateHabit: vi.fn(), createHabitsBulk: vi.fn(), logHabit: vi.fn(), createGoal: vi.fn(), setWeekStartDay: vi.fn(), deferPushRegistration: vi.fn(), recordCompletion: vi.fn(), finishOnboarding: vi.fn() } satisfies OnboardingActions

function captureScreens(locale: string, messages: typeof en): string[] {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }))
  useOnboardingDraftStore.setState({ introSeen: false })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <OnboardingActionsProvider actions={actions} isLive={false}><OnboardingFlow guided /></OnboardingActionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  )
  const screens: string[] = []
  for (let index = 0; index < 4; index += 1) {
    screens.push(document.querySelector('[data-question-flow]')!.outerHTML)
    if (index < 3) fireEvent.click(screen.getByRole('button', { name: messages.onboarding.flow.continue }))
  }
  cleanup()
  vi.unstubAllGlobals()
  return screens
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const lineCount = (element: Element) => {
      const tops = new Set<number>()
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) tops.add(Math.round(rect.top / 4))
      }
      return tops.size
    }
    const flow = document.querySelector('[data-question-flow]')!
    const main = flow.querySelector('[data-flow-scroll]')!.getBoundingClientRect()
    const block = flow.querySelector('[data-flow-scroll] > div')!.getBoundingClientRect()
    const sentence = flow.querySelector<HTMLElement>('[data-intro-sentence]')
    return {
      title: lineCount(flow.querySelector('h1')!),
      labels: [...flow.querySelectorAll('button')].filter((button) => button.textContent.trim()).map((button) => ({ label: button.textContent.trim(), lines: lineCount(button) })),
      sentenceClipped: sentence ? sentence.scrollHeight > sentence.clientHeight + 1 || sentence.scrollWidth > sentence.clientWidth + 1 : false,
      centreOffset: Math.abs((block.top + block.bottom) / 2 - (main.top + main.bottom) / 2),
      underHeaderOffset: Math.abs(block.top - main.top),
      blockFits: block.height < main.height,
      optionWidthShares: [...flow.querySelectorAll('[data-option-group]')].flatMap((group) => [...group.querySelectorAll('[data-option-card]')].map((card) => Math.round(card.getBoundingClientRect().width / group.getBoundingClientRect().width * 100) / 100)),
    }
  })
}

const PHONES = [{ width: 360, height: 780 }, { width: 375, height: 667 }, { width: 412, height: 915 }] as const
const MODE_ORDER = ['fixed', 'flexible', 'interval', 'oneTime'] as const

interface WalkScreen { name: string; markup: string }

function heading(): string { return document.querySelector('[data-question-flow] h1')!.textContent }

async function walkScreens(locale: string, messages: typeof en): Promise<WalkScreen[]> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }))
  useOnboardingDraftStore.setState({ introSeen: false })
  const created = { ...actions, createHabit: vi.fn(async () => ({ id: 'habit-1', title: 'Walk the dog' })) }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <OnboardingActionsProvider actions={created} isLive={false}><OnboardingFlow guided /></OnboardingActionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  )
  const flow = messages.onboarding.flow
  const screens: WalkScreen[] = []
  const grab = (name: string) => { screens.push({ name: `${name} (${heading()})`, markup: document.querySelector('[data-question-flow]')!.outerHTML }) }
  const press = async (label: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: label })) }) }
  const summaryRow = (step: 'what' | 'mode' | 'time' | 'days' | 'unit' | 'quantity' | 'interval') => new RegExp(`^${flow.guided.summary[step]}`)
  for (const index of [0, 1, 2]) { grab(`intro ${index}`); await press(flow.continue) }
  grab('what empty')
  await press(flow.continue)
  grab('what hint')
  await act(async () => { fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Walk the dog' } }) })
  grab('what typed')
  await press(flow.continue)
  grab('after what')
  for (const mode of MODE_ORDER) {
    if (heading() !== flow.when.scheduleMode) await press(summaryRow('mode'))
    grab(`mode choice ${mode}`)
    await press(flow.guided.mode[mode])
    for (let guard = 0; guard < 4 && heading() !== flow.guided.summary.question; guard += 1) {
      grab(`${mode} detail ${guard}`)
      const next = screen.queryByRole('button', { name: flow.continue })
      if (next) await press(next.textContent)
      else await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-option-group] [data-option-card]')!) })
    }
  }
  grab('summary')
  await press(summaryRow('time'))
  grab('time')
  await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-option-group] [data-option-card]')!) })
  grab('summary after time')
  await press(flow.create)
  grab('remind')
  cleanup()
  vi.unstubAllGlobals()
  return screens
}

async function measureWalk(page: Page) {
  return page.evaluate(() => {
    const lineCount = (element: Element) => {
      const tops = new Set<number>()
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) tops.add(Math.round(rect.top / 4))
      }
      return tops.size
    }
    const flow = document.querySelector('[data-question-flow]')!
    const scroll = flow.querySelector('[data-flow-scroll]')!
    const line = flow.querySelector('[data-flow-orbit-group] p')
    const mascots = [...flow.querySelectorAll('svg[data-orbit-mascot], [data-orbit-mascot]')]
    const optionCards = [...flow.querySelectorAll('[data-option-card]')]
    return {
      overflow: scroll.scrollHeight - scroll.clientHeight,
      slack: Math.round(scroll.clientHeight - (scroll.firstElementChild!.getBoundingClientRect().height)),
      pageOverflow: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      title: lineCount(flow.querySelector('h1')!),
      line: line ? lineCount(line) : 0,
      mascotSizes: [...flow.querySelectorAll('[data-flow-orbit-group] svg')].map((svg) => Math.round(svg.getBoundingClientRect().width)),
      mascots: mascots.length,
      counter: /\b0?\d\s*\/\s*0?\d\b/.test(flow.querySelector('header')?.textContent ?? ''),
      iconlessCards: optionCards.filter((card) => !card.querySelector('svg')).map((card) => card.textContent.trim()),
      optionCards: optionCards.length,
      primaryDisabled: [...flow.querySelectorAll('[data-flow-primary] button')].filter((button) => (button as HTMLButtonElement).disabled).length,
    }
  })
}

describe('guided onboarding layout', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (pending) => { launch = pending; browser = await pending })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  }, 30_000)
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it.each(LOCALES.flatMap(({ locale, messages }) => WIDTHS.flatMap((width) => HEIGHTS.map((height) => ({ locale, messages, width, height })))))('holds each intro title and action label on one line, the first question in two lines at most, one option per row, and centres the block that fits at $width by $height in $locale', async ({ locale, messages, width, height }) => {
    const screens = captureScreens(locale, messages)
    const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    try {
      for (const [index, markup] of screens.entries()) {
        await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens}}body{margin:0;background:var(--bg)}#frame{display:flex;flex-direction:column;width:${width}px;height:${height}px}</style><div id="frame">${markup}</div>`)
        await loadAppFonts(page)
        const result = await measure(page)
        expect(result.title, `title of screen ${index}`).toBeLessThanOrEqual(index < 3 ? 1 : 2)
        for (const label of result.labels) expect(label.lines, label.label).toBe(1)
        expect(result.sentenceClipped).toBe(false)
        for (const share of result.optionWidthShares) expect(share, `each option of screen ${index} fills its row`).toBe(1)
        if (index < 3) expect(result.blockFits, `screen ${index} fits`).toBe(true)
        if (result.blockFits) expect(result.centreOffset, `centre of screen ${index}`).toBeLessThanOrEqual(1)
        else expect(result.underHeaderOffset, `screen ${index} is taller than the space, so it starts under the header`).toBeLessThanOrEqual(1)
      }
    } finally { await page.close() }
  }, 60_000)
})

describe('guided onboarding on a phone', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (pending) => { launch = pending; browser = await pending })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  }, 30_000)
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it.each(LOCALES.flatMap(({ locale, messages }) => PHONES.map((phone) => ({ locale, messages, ...phone }))))('shows each onboarding screen with no vertical scroll, one 48 mascot, at most one line for the Orbit line and the question, an icon on each option and an enabled action at $width by $height in $locale', async ({ locale, messages, width, height }) => {
    const screens = await walkScreens(locale, messages)
    const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    const measured: string[] = []
    try {
      for (const { name, markup } of screens) {
        await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens}}body{margin:0;background:var(--bg)}#frame{display:flex;flex-direction:column;width:${width}px;height:${height}px}</style><div id="frame">${markup}</div>`)
        await loadAppFonts(page)
        const result = await measureWalk(page)
        measured.push(`${name}: overflow ${result.overflow} px, slack ${result.slack} px, title ${result.title} line, Orbit line ${result.line} line, ${result.optionCards} options with an icon`)
        expect(result.overflow, `${name} scrolls`).toBeLessThanOrEqual(0)
        expect(result.pageOverflow, `${name} scrolls the page`).toBeLessThanOrEqual(0)
        expect(result.title, `${name} title lines`).toBeLessThanOrEqual(1)
        expect(result.line, `${name} Orbit line lines`).toBeLessThanOrEqual(1)
        expect(result.mascotSizes, `${name} mascots`).toEqual([48])
        expect(result.counter, `${name} counter`).toBe(false)
        expect(result.iconlessCards, `${name} options without an icon`).toEqual([])
        expect(result.primaryDisabled, `${name} disabled action`).toBe(0)
      }
    } finally { await page.close() }
    if (process.env.MEASURE) process.stdout.write(`Measured ${locale} ${width}x${height}, ${screens.length} screens:\n${measured.join('\n')}\n`)
  }, 120_000)
})
