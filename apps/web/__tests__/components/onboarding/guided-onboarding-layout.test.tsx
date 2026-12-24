import { settleAnimations } from '@/e2e/layout/settle-animations'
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
const VIEWPORTS = [{ width: 360, height: 640 }, { width: 1280, height: 800 }] as const
const actions = { createHabit: vi.fn(), updateHabit: vi.fn(), createHabitsBulk: vi.fn(), logHabit: vi.fn(), createGoal: vi.fn(), setWeekStartDay: vi.fn(), deferPushRegistration: vi.fn(), recordCompletion: vi.fn(), finishOnboarding: vi.fn() } satisfies OnboardingActions

const MODE_ORDER = ['fixed', 'flexible', 'interval', 'oneTime'] as const

interface WalkScreen { name: string; markup: string }

function heading(): string { return document.querySelector('[data-onboarding-flow]')!.getAttribute('data-view')! }

async function walkScreens(locale: string, messages: typeof en): Promise<WalkScreen[]> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }))
  useOnboardingDraftStore.setState({ introSeen: false })
  const created = { ...actions, createHabit: vi.fn(async () => ({ id: 'habit-1', title: 'Walk the dog' })) }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <OnboardingActionsProvider actions={created} isLive={false}><OnboardingFlow /></OnboardingActionsProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  )
  const flow = messages.onboarding.flow
  const screens: WalkScreen[] = []
  const grab = (name: string) => { screens.push({ name: `${name} (${heading()})`, markup: document.querySelector('[data-screen]')!.outerHTML }) }
  const press = async (label: string | RegExp) => {
    const control = (screen.queryByRole('button', { name: label }) ?? screen.queryByRole('radio', { name: label }))
    if (!control) throw new Error(`${String(label)} not found in view ${heading()}: ${[...document.querySelectorAll('[data-screen] button')].map((b) => `${b.getAttribute('role') ?? 'button'}:${b.getAttribute('aria-label') ?? b.textContent}`).join(' | ')}`)
    await act(async () => { fireEvent.click(control) })
  }
  const summaryRow = (step: 'what' | 'mode' | 'time' | 'days' | 'unit' | 'quantity' | 'interval') => new RegExp(`^${flow.sentence.change.replace('{part}', flow.guided.summary[step]).replace(/\{value\}.*$/, '')}`)
  for (const index of [0, 1, 2]) { grab(`intro ${index}`); await press(flow.continue) }
  grab('what empty')
  await press(flow.continue)
  grab('what hint')
  await act(async () => { fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Walk the dog' } }) })
  grab('what typed')
  await press(flow.continue)
  grab('after what')
  for (const mode of MODE_ORDER) {
    if (heading() !== 'mode') await press(summaryRow('mode'))
    grab(`mode choice ${mode}`)
    await press(flow.guided.mode[mode])
    for (let guard = 0; guard < 4 && heading() !== 'summary'; guard += 1) {
      grab(`${mode} detail ${guard}`)
      const next = screen.queryByRole('button', { name: flow.continue })
      if (next) await press(next.textContent)
      else await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-option-group] [data-option-card], [role=radiogroup] [role=radio]')!) })
    }
  }
  grab('summary')
  await press(summaryRow('time'))
  grab('time')
  await act(async () => { fireEvent.click(document.querySelector<HTMLElement>('[data-option-group] [data-option-card], [role=radiogroup] [role=radio]')!) })
  await press(flow.continue)
  grab('summary after time')
  await press(flow.create)
  grab('remind')
  cleanup()
  vi.unstubAllGlobals()
  return screens
}


async function measureScreen(page: Page) {
  return page.evaluate(() => {
    const view = { width: document.documentElement.clientWidth, height: window.innerHeight }
    const screenBox = document.querySelector('[data-screen]')!
    const controls = [...screenBox.querySelectorAll<HTMLElement>('button, [role="radio"], input, textarea, a[href]')].filter((control) => {
      const box = control.getBoundingClientRect()
      return box.width > 0 && box.height > 0 && getComputedStyle(control).visibility !== 'hidden'
    })
    const boxes = controls.map((control) => { const box = control.getBoundingClientRect(); return { name: control.getAttribute('aria-label') ?? (control.textContent.trim() || control.tagName), left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height } })
    const overlaps = boxes.flatMap((first, index) => boxes.slice(index + 1).filter((second) => first.left < second.right - 1 && second.left < first.right - 1 && first.top < second.bottom - 1 && second.top < first.bottom - 1).map((second) => `${first.name} / ${second.name}`))
    const cut = [...screenBox.querySelectorAll<HTMLElement>('h1, button, p, label')].filter((node) => node.clientWidth > 1 && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible').map((node) => `${node.tagName}.${node.className}: ${node.textContent.trim().slice(0, 40)} ${node.scrollWidth}/${node.clientWidth} ${getComputedStyle(node).textOverflow}`)
    const wordsOutside = [...screenBox.querySelectorAll<HTMLElement>('h1, button, p')].flatMap((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const box = range.getBoundingClientRect()
      return box.width > 0 && (box.left < -0.5 || box.right > view.width + 0.5) ? [node.textContent.trim().slice(0, 40)] : []
    })
    return { view, boxes, overlaps, cut, wordsOutside, pageOverflowX: document.documentElement.scrollWidth - view.width,
      wide: [...screenBox.querySelectorAll('*')].filter((node) => node.getBoundingClientRect().right > view.width + 0.5).slice(0, 4).map((node) => `${node.tagName}.${String(node.getAttribute('class'))}[${node.getAttribute('data-scene')}] ${Math.round(node.getBoundingClientRect().left)}-${Math.round(node.getBoundingClientRect().right)}`), headings: screenBox.querySelectorAll('h1').length }
  })
}

describe('guided onboarding screens', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (pending) => { launch = pending; browser = await pending })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  }, 30_000)
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it.each(LOCALES.flatMap(({ locale, messages }) => VIEWPORTS.map((viewport) => ({ locale, messages, ...viewport }))))('keeps each control visible, 44 px high, inside the margin and off the others, and no text cut at $width by $height in $locale', async ({ locale, messages, width, height }) => {
    const screens = await walkScreens(locale, messages)
    expect(screens.length).toBeGreaterThanOrEqual(8)
    const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    try {
      for (const { name, markup } of screens) {
        await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens}}body{margin:0;background:var(--bg)}#frame{display:flex;flex-direction:column;width:${width}px;height:${height}px}</style><div id="frame">${markup}</div>`)
        await loadAppFonts(page)
        await page.locator('#frame').evaluate(settleAnimations)
        const result = await measureScreen(page)
        expect(result.headings, `${name} has at most one title`).toBeLessThanOrEqual(1)
        expect(result.boxes.length, `${name} has a control`).toBeGreaterThan(0)
        expect(result.overlaps, `${name} controls overlap`).toEqual([])
        expect(result.cut, `${name} cut text`).toEqual([])
        expect(result.wordsOutside, `${name} words outside the window`).toEqual([])
        expect(result.pageOverflowX, `${name} scrolls sideways ${result.wide.join(' ; ')}`).toBeLessThanOrEqual(0)
        for (const box of result.boxes) {
          expect(box.height, `${name}: ${box.name} height`).toBeGreaterThanOrEqual(44)
          expect(box.left, `${name}: ${box.name} left`).toBeGreaterThanOrEqual(0)
          expect(box.right, `${name}: ${box.name} right`).toBeLessThanOrEqual(result.view.width)
        }
      }
    } finally { await page.close() }
  }, 120_000)
})
