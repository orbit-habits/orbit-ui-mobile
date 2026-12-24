import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { NextIntlClientProvider } from 'next-intl'
import { render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { ShellWide } from '@/components/shell/shell-wide'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), replace: vi.fn() }), usePathname: () => '/habits/habit-1', useParams: () => ({}) }))
vi.mock('@/app/(app)/today-provider', () => ({ useToday: () => '2026-08-29' }))
vi.mock('@/components/habits/create-habit-modal', () => ({ CreateHabitModal: () => null }))

const METRICS = { currentStreak: 2, longestStreak: 4, weeklyCompletionRate: 80, monthlyCompletionRate: 75, totalCompletions: 2, lastCompletedDate: null }

function stubApi(isError: boolean) {
  const answers: Record<string, () => Response> = {
    [API.profile.get]: () => (isError ? new Response('{}', { status: 500 }) : Response.json(createMockProfile({ timeZone: 'UTC' }))),
    [API.habits.get('habit-1')]: () => Response.json({ ...makeHabitDetail(), children: [], linkedGoals: [], slipAlertEnabled: false, tags: [] }),
    [API.habits.metrics('habit-1')]: () => Response.json(METRICS),
  }
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    return Promise.resolve(answers[path]?.() ?? Response.json([]))
  })
}

const cases = [320, 412, 480, 840, 1100, 1200, 1352, 1600].flatMap((width) => (['pt-BR', 'en'] as const).flatMap((locale) =>
  [false, true].map((isError) => ({ width, locale, isError })),
))

describe('habit detail page edge in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('keeps the words of the page inside the window, on the margin of the back arrow below 1024, in $locale at $width with error $isError', async ({ width, locale, isError }) => {
    stubApi(isError)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const view = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC"><QueryClientProvider client={queryClient}>
      <ShellWide nav={false}><HabitDetailScreen habitId="habit-1" /></ShellWide>
    </QueryClientProvider></NextIntlClientProvider>)
    await waitFor(() => expect(view.container.querySelector(isError ? '[data-screen="moment"] h1' : '[data-habit-detail-content] h1')).not.toBeNull())
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><style>*{animation:none!important;transition:none!important}</style>${view.container.innerHTML}`)
      const geometry = await page.evaluate((error) => {
        const content = document.querySelector('[data-habit-detail-content]')
        const title = document.querySelector('[data-screen="moment"] h1')
        const arrow = document.querySelector('header[data-back] button svg')!.getBoundingClientRect()
        const range = document.createRange()
        if (title) range.selectNodeContents(title)
        const words = error ? range.getBoundingClientRect() : content!.getBoundingClientRect()
        const padding = !error && content ? Number.parseFloat(getComputedStyle(content).paddingLeft) : 0
        return { arrowLeft: arrow.left, arrowRight: arrow.right, wordsLeft: words.left + padding, wordsRight: words.right, wordsWidth: words.width, windowWidth: innerWidth, sideways: document.documentElement.scrollWidth - innerWidth }
      }, isError)
      expect(geometry.wordsWidth, JSON.stringify(geometry)).toBeGreaterThan(0)
      expect(geometry.wordsRight, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.windowWidth + 0.5)
      expect(geometry.sideways, JSON.stringify(geometry)).toBeLessThanOrEqual(0)
      if (width < 1024) expect(Math.abs(geometry.wordsLeft - geometry.arrowLeft), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
    } finally {
      await page.close()
      view.unmount()
      vi.unstubAllGlobals()
    }
  })
})
