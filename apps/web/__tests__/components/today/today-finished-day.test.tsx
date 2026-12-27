import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { getAccountDay } from '@orbit/shared/utils'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { TodayPageClient } from '@/app/(app)/today-page-client'
import { TodayProvider } from '@/app/(app)/today-provider'
import { profileFixture } from '@/test-support/hermetic/mock-api/fixtures/profile'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { useUIStore } from '@/stores/ui-store'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('account-a') } : undefined), set: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)

const date = getAccountDay(new Date(), 'UTC')
const messagesOf = { en, 'pt-BR': ptBr }

function finishedDay(locale: 'en' | 'pt-BR', others: ReturnType<typeof makeHabitScheduleItem>[] = []) {
  let done = makeHabitScheduleItem({ id: 'done-1', title: 'Read', dueDate: date, scheduledDates: [date], children: [], hasSubHabits: false,
    isCompleted: true, isLoggedInRange: true, instances: [{ date, status: 'Completed', logId: 'log-1' }] })
  const profile = { ...profileFixture, language: locale, timeZone: 'UTC' }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), profile)
  client.setQueryData(habitKeys.count(), 1)
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    vi.setSystemTime(Date.now() + 1)
    const path = input instanceof Request ? input.url : input.toString()
    if (init?.method === 'POST' && path.endsWith(API.habits.log('done-1'))) {
      done = { ...done, isCompleted: false, isLoggedInRange: false, instances: [{ date, status: 'Pending', logId: null }] }
      return Response.json({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 0 })
    }
    const body = path.startsWith(API.habits.list) ? { items: [done, ...others], totalCount: 1 + others.length, totalPages: 1, page: 1, pageSize: 200 } : path === API.profile.get ? profile : []
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  })
  return render(<NextIntlClientProvider locale={locale} messages={messagesOf[locale]} timeZone="UTC">
    <QueryClientProvider client={client}><TodayProvider><TodayPageClient initialToday={date} initialHabits={null} initialProfile={profile} /></TodayProvider></QueryClientProvider>
  </NextIntlClientProvider>)
}

describe('the finished day of the Today page', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (next) => { launch = next; browser = await next })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); useUIStore.setState(useUIStore.getInitialState()) })
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it.each(['en', 'pt-BR'] as const)('says the day is done, offers tomorrow and the list, and Orbit celebrates in %s', async (locale) => {
    const messages = messagesOf[locale]
    const view = finishedDay(locale)
    expect(await screen.findByText(messages.habits.allDoneHint)).toBeInTheDocument()
    const moment = view.container.querySelector('[data-screen="moment"]')!
    for (const word of messages.today.done.title.split('|')) expect(moment).toHaveTextContent(word)
    expect(moment.querySelector('[data-scene-act="system"]')).not.toBeNull()
    expect(moment.querySelector('[data-scene-party]')).not.toBeNull()
    expect(screen.getByRole('button', { name: messages.habits.seeUpcoming })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: messages.today.return.seeDay }))
    await waitFor(() => expect(view.container.querySelector('[data-screen="moment"]')).toBeNull())
    expect(screen.queryByText(messages.habits.allDoneHint)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: messages.nav.today })).toBeInTheDocument()
  })

  it('does not call the day finished while a filter shows only a subset of the habits', async () => {
    useUIStore.getState().setFilters({ frequencyUnit: 'Month' })
    const view = finishedDay('en')
    expect(await screen.findByRole('heading', { level: 1, name: en.nav.today })).toBeInTheDocument()
    expect(view.container.querySelector('[data-screen="moment"]')).toBeNull()
    expect(screen.queryByText(en.habits.allDoneHint)).not.toBeInTheDocument()
  })

  it('brings the list back when the last log is undone from the day list', async () => {
    const view = finishedDay('en')
    await screen.findByText(en.habits.allDoneHint)
    fireEvent.click(screen.getByRole('button', { name: en.today.return.seeDay }))
    const moon = await waitFor(() => { const found = view.container.querySelector<HTMLElement>('[data-habit-id="done-1"]'); expect(found).not.toBeNull(); return found! })
    expect(moon).toHaveClass('k-done')
    await act(async () => { fireEvent.click(moon.querySelector('[data-habit-row-control="check"]')!) })
    await waitFor(() => expect(view.container.querySelector('[data-habit-id="done-1"]')).not.toHaveClass('k-done'))
    expect(view.container.querySelector('[data-screen="moment"]')).toBeNull()
    expect(screen.queryByText(en.habits.allDoneHint)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: en.nav.today })).toBeInTheDocument()
  })

  it('does not call the day finished while one habit is still open', async () => {
    const open = makeHabitScheduleItem({ id: 'open-1', title: 'Walk', dueDate: date, scheduledDates: [date], children: [], hasSubHabits: false })
    const view = finishedDay('en', [open])
    expect(await screen.findByRole('heading', { level: 1, name: en.nav.today })).toBeInTheDocument()
    expect(view.container.querySelector('[data-screen="moment"]')).toBeNull()
    expect(screen.queryByText(en.habits.allDoneHint)).not.toBeInTheDocument()
  })

  it.each(['en', 'pt-BR'] as const)('keeps every word and way of the finished day inside 360 by 640 in %s', async (locale) => {
    const view = finishedDay(locale)
    await screen.findByText(messagesOf[locale].habits.allDoneHint)
    const page = await browser.newPage({ viewport: { width: 360, height: 640 }, reducedMotion: 'reduce' })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body>${view.container.innerHTML}</body></html>`)
      await loadAppFonts(page)
      const geometry = await page.evaluate(() => {
        const speech = document.querySelector('.k-speech')!
        const words: { left: number; right: number; top: number; bottom: number }[] = []
        const walker = document.createTreeWalker(speech, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          words.push(...[...range.getClientRects()].map((rect) => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })))
        }
        const ways = [...speech.querySelectorAll('button')].filter((way) => !way.closest('[hidden]')).map((way) => way.getBoundingClientRect())
        const cut = [...speech.querySelectorAll<HTMLElement>('*')].filter((element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== 'visible').length
        return { words, ways: ways.map((way) => ({ left: way.left, right: way.right, top: way.top, bottom: way.bottom, height: way.height })), cut, scroll: document.documentElement.scrollWidth }
      })
      const note = JSON.stringify(geometry)
      expect(geometry.words.length, note).toBeGreaterThan(0)
      for (const rect of [...geometry.words, ...geometry.ways]) {
        expect(rect.left, note).toBeGreaterThanOrEqual(15.5)
        expect(rect.right, note).toBeLessThanOrEqual(360 - 15.5)
        expect(rect.top, note).toBeGreaterThanOrEqual(0)
        expect(rect.bottom, note).toBeLessThanOrEqual(640)
      }
      expect(geometry.ways).toHaveLength(2)
      for (const way of geometry.ways) expect(way.height, note).toBeGreaterThanOrEqual(44)
      expect(geometry.cut, note).toBe(0)
      expect(geometry.scroll, note).toBeLessThanOrEqual(360)
    } finally { await page.close(); view.unmount() }
  })
})
