import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { afterAll, beforeAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { IntlMessageFormat } from 'intl-messageformat'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { habitMetricsSchema, type HabitDetail, type HabitMetrics, type NormalizedHabit } from '@orbit/shared/types/habit'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { StatTile } from '@/components/ui/stat-tile'

vi.mock('@/hooks/use-duplicate-habit', () => ({ useDuplicateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('next-intl', () => ({
  useLocale: () => mocks.language,
  useTranslations: (namespace?: string) => (key: string, values?: Record<string, number>) => translate(namespace ? `${namespace}.${key}` : key, values),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))
vi.mock('@/app/(app)/today-provider', () => ({ useToday: () => '2026-08-29' }))
vi.mock('@/components/ui/stat-tile', async (original) => ({
  ...(await original<typeof import('@/components/ui/stat-tile')>()),
  StatTile: vi.fn((props: React.ComponentProps<typeof StatTile>) => <output>{props.label}{'value' in props ? props.value : ''}</output>),
}))
const mocks = vi.hoisted(() => ({
  detail: null as HabitDetail | null,
  metrics: undefined as HabitMetrics | undefined,
  loading: false,
  error: false,
  logs: [] as [] | undefined,
  refetchLogs: vi.fn(),
  refetchMetrics: vi.fn(),
  language: 'en',
  habitsById: new Map<string, NormalizedHabit>(),
}))

function translate(key: string, values?: Record<string, number>): string {
  const catalog = mocks.language === 'pt-BR' ? ptBR : en
  const value = key.split('.').reduce<unknown>((branch, part) =>
    typeof branch === 'object' && branch !== null ? Reflect.get(branch, part) : undefined, catalog)
  if (typeof value !== 'string') return key
  return values ? String(new IntlMessageFormat(value, mocks.language).format(values)) : value
}

vi.mock('@/hooks/use-habit-queries', () => ({
  useHabitDetail: () => ({ data: mocks.detail, isLoading: false, isError: false }),
  useHabitLogs: () => ({ data: mocks.logs, isError: mocks.logs === undefined, refetch: mocks.refetchLogs }),
  useHabitMetrics: () => ({ data: mocks.metrics, isLoading: mocks.loading, isError: mocks.error, refetch: mocks.refetchMetrics }),
  useHabits: () => ({ data: { habitsById: mocks.habitsById, topLevelHabits: [] }, isLoading: false, isError: false }),
}))
vi.mock('@/hooks/use-habits', () => ({
  useLogHabit: () => ({ mutateAsync: vi.fn() }),
  useUpdateHabit: () => ({ mutateAsync: vi.fn() }),
  useUpdateChecklist: () => ({ mutateAsync: vi.fn() }),
  useDeleteHabit: () => ({ mutateAsync: vi.fn() }),
}))

vi.mock('@/hooks/use-habit-logging', () => {

return { useSkipHabit: () => ({ mutateAsync: vi.fn(), isPending: false }), useLogHabit: () => ({ mutateAsync: vi.fn() }) }
})

vi.mock('@/hooks/use-update-habit', () => {

return { useUpdateHabit: () => ({ mutateAsync: vi.fn() }) }
})

vi.mock('@/hooks/use-update-checklist', () => {

return { useUpdateChecklist: () => ({ mutateAsync: vi.fn() }) }
})

vi.mock('@/hooks/use-delete-habit', () => {

return { useDeleteHabit: () => ({ mutateAsync: vi.fn() }) }
})
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { hasProAccess: true, timeZone: 'UTC', language: mocks.language, weekStartDay: 1 } }),
}))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/hooks/use-reschedule-suggestion', () => ({ useRescheduleSuggestion: () => ({ suggestion: null, error: null }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))
vi.mock('@/components/habits/habit-detail-fields', () => ({ HabitDetailFields: () => null, HabitDetailSchedule: () => null }))
vi.mock('@/components/habits/create-habit-modal', () => ({ CreateHabitModal: () => null }))
vi.mock('@/components/habits/habit-checklist', () => ({ HabitChecklist: () => null }))
vi.mock('@/components/habits/habit-form-fields/habit-emoji-selector', () => ({ HabitEmojiSelector: () => null }))
vi.mock('@/components/ui/confirm-sheet', () => ({ ConfirmSheet: () => null }))

beforeEach(() => {
  mocks.detail = { ...makeHabitDetail(), children: [] }
  mocks.metrics = habitMetricsSchema.parse({ currentStreak: 2, longestStreak: 4, weeklyCompletionRate: 80, monthlyCompletionRate: 74.6, totalCompletions: 2, lastCompletedDate: null })
  mocks.loading = false
  mocks.error = false
  mocks.logs = []
  mocks.refetchLogs.mockClear()
  mocks.refetchMetrics.mockClear()
  mocks.language = 'en'
  mocks.habitsById = new Map()
})

afterEach(() => { cleanup(); vi.mocked(StatTile).mockClear() })

function renderDetail() {
  const view = render(<HabitDetailScreen habitId="habit-1" />)
  return { ...view, rerenderDetail: () => view.rerender(<HabitDetailScreen habitId="habit-1" />) }
}

describe('habit detail stat card', () => {
  it.each(['en', 'pt-BR'])('renders three label and value rows in one card in %s', (language) => {
    mocks.language = language
    const { container } = renderDetail()
    const cards = container.querySelectorAll('[data-habit-detail-content] [data-habit-detail-stat-card]')
    expect(cards).toHaveLength(1)
    const rows = cards[0]!.querySelectorAll('.k-facts > div')
    expect(rows).toHaveLength(3)
    expect(Array.from(rows, (row) => `${row.querySelector('dt')!.textContent}${row.querySelector('dd')!.textContent}`)).toEqual([
      `${translate('habits.detail.currentStreak')}2`,
      `${translate('habits.detail.longestStreak')}4`,
      `${translate('habits.detail.monthlyRate')}75%`,
    ])
    expect(StatTile).not.toHaveBeenCalled()
  })

  it('shows the figures under the sub-habits of a habit that has some, and they open the history', () => {
    mocks.detail = makeHabitDetail()
    const { container } = render(<HabitDetailScreen habitId="habit-1" />)
    const cards = container.querySelectorAll('[data-habit-detail-stat-card]')
    expect(cards).toHaveLength(1)
    const list = container.querySelector('[data-testid="detail-children"]')!
    expect(list.compareDocumentPosition(cards[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(cards[0] as HTMLElement).getByText(translate('habits.detail.longestStreak'))).toBeInTheDocument()
    fireEvent.click(within(cards[0] as HTMLElement).getByRole('button', { name: translate('habits.detail.history') }))
    expect(screen.getByRole('dialog', { name: translate('habits.detail.history') })).toBeInTheDocument()
  })

  it('uses Sem deslize for an avoid habit in Portuguese', () => {
    mocks.language = 'pt-BR'
    mocks.detail = { ...makeHabitDetail(), isBadHabit: true, children: [] }
    const { container } = renderDetail()
    const card = container.querySelector('[data-habit-detail-stat-card]')!
    expect(card).not.toBeNull()
    expect(within(card as HTMLElement).getByText('Sem deslize')).toBeInTheDocument()
    expect(within(card as HTMLElement).queryByText(ptBR.habits.detail.currentStreak)).not.toBeInTheDocument()
  })

  it('keeps the same three rows while loading and marks the card busy', () => {
    mocks.loading = true
    mocks.metrics = undefined
    const view = renderDetail()
    const card = view.container.querySelector('[data-habit-detail-stat-card]')!
    expect(card).not.toBeNull()
    expect(card).toHaveAttribute('aria-busy', 'true')
    const rows = card.querySelectorAll('.k-facts > div')
    expect(rows).toHaveLength(3)
    expect(card).toHaveAttribute('aria-label', en.common.loading)
    for (const row of rows) expect(row.querySelector('dd')).toHaveTextContent('...')
    expect(within(card as HTMLElement).queryByText(en.common.loading)).not.toBeInTheDocument()
    expect(StatTile).not.toHaveBeenCalled()
    mocks.loading = false
    mocks.metrics = habitMetricsSchema.parse({ currentStreak: 2, longestStreak: 4, weeklyCompletionRate: 80, monthlyCompletionRate: 75, totalCompletions: 2, lastCompletedDate: null })
    view.rerenderDetail()
    expect(view.container.querySelector('[data-habit-detail-stat-card]')).toBe(card)
    expect(card).not.toHaveAttribute('aria-busy', 'true')
    expect(card.querySelectorAll('.k-facts > div')).toHaveLength(3)
  })

  it.each(['en', 'pt-BR'])('shows the days and the record of a habit to avoid that has no slip yet in %s', (language) => {
    mocks.language = language
    mocks.detail = { ...makeHabitDetail(), isBadHabit: true, children: [] }
    mocks.metrics = habitMetricsSchema.parse({ currentStreak: 113, longestStreak: 113, weeklyCompletionRate: 100, monthlyCompletionRate: 100, totalCompletions: 0, lastCompletedDate: null })
    const { container } = renderDetail()
    const rows = container.querySelectorAll('.k-facts > div')
    expect(Array.from(rows, (row) => `${row.querySelector('dt')!.textContent}${row.querySelector('dd')!.textContent}`)).toEqual([
      `${translate('habits.detail.daysFree')}113`,
      `${translate('habits.detail.longestStreak')}113`,
      `${translate('habits.detail.monthlyRate')}100%`,
    ])
  })

  it.each(['en', 'pt-BR'])('shows the clean days of a habit to avoid at the top and in the card in %s', (language) => {
    mocks.language = language
    mocks.detail = { ...makeHabitDetail(), isBadHabit: true, children: [] }
    mocks.habitsById = new Map([[mocks.detail.id, createMockHabit({ id: mocks.detail.id, isBadHabit: true, cleanDays: 10 })]])
    const { container } = renderDetail()
    expect(screen.getAllByText(/10/).length).toBeGreaterThan(0)
    const row = container.querySelector('.k-facts > div')!
    expect(`${row.querySelector('dt')!.textContent}${row.querySelector('dd')!.textContent}`).toBe(`${translate('habits.detail.daysFree')}10`)
  })

  it('shows a dash and never 0% for a habit to avoid that has not started', () => {
    mocks.detail = { ...makeHabitDetail(), isBadHabit: true, children: [] }
    mocks.metrics = habitMetricsSchema.parse({ currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null, hasRate: false })
    const { container } = renderDetail()
    expect(container.querySelectorAll('.k-facts > div')[2]!.querySelector('dd')).toHaveTextContent(/^-$/)
  })

  it.each(['missing', 'empty'])('keeps the three figures, with 0, 0 and a dash, for %s metrics', (state) => {
    if (state === 'missing') mocks.metrics = undefined
    if (state === 'empty') mocks.metrics = { ...mocks.metrics!, totalCompletions: 0 }
    renderDetail()
    expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('-')).toBeInTheDocument()
    expect(screen.getByText(en.habits.detail.longestStreak)).toBeInTheDocument()
  })

  it('shows no figure, and a way to try again, when the figures did not load', () => {
    mocks.error = true
    renderDetail()
    const card = document.querySelector<HTMLElement>('[data-habit-detail-stat-card]')!
    expect([...card.querySelectorAll('dd')].map((value) => value.textContent)).toEqual(['-', '-', '-'])
    fireEvent.click(within(card).getByRole('button', { name: en.habits.detail.retry }))
    expect(mocks.refetchMetrics).toHaveBeenCalledOnce()
  })

  it('does not call a habit open, and offers to try again, when its activity did not load', () => {
    mocks.logs = undefined
    renderDetail()
    expect(screen.getByRole('button', { name: en.habits.logHabit })).toBeDisabled()
    expect(screen.getByText(en.habits.detail.logsError)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.habits.detail.retry }))
    expect(mocks.refetchLogs).toHaveBeenCalledOnce()
  })
})

describe('habit detail figures keep the rules of the page', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    const bodyFont = readFileSync(require.resolve('@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf')).toString('base64')
    const displayFont = readFileSync(require.resolve('@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.ttf')).toString('base64')
    stylesheet += `@font-face { font-family: GeometryGeist; src: url(data:font/ttf;base64,${bodyFont}); } @font-face { font-family: GeometryDisplay; font-weight: 600; src: url(data:font/ttf;base64,${displayFont}); } :root { --font-geist: GeometryGeist; --font-space-grotesk: GeometryDisplay; }`
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([360, 412, 1280].flatMap((width) => ['en', 'pt-BR'].flatMap((language) => [false, true].map((isBadHabit) => ({ width, language, isBadHabit })))))('shows three readable figures inside the margin, 44 points tall and apart at $width wide in $language with avoid $isBadHabit', async ({ width, language, isBadHabit }) => {
    mocks.language = language
    mocks.detail = { ...makeHabitDetail(), isBadHabit, children: [] }
    const view = renderDetail()
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${view.container.querySelector('[data-habit-detail-content]')!.outerHTML}`)
      await page.evaluate(() => document.fonts.ready)
      const geometry = await page.locator('[data-habit-detail-stat-card] button').evaluate((button) => {
        const box = button.getBoundingClientRect()
        const figures = Array.from(button.querySelectorAll('.k-facts > div'), (figure) => {
          const rect = figure.getBoundingClientRect()
          const label = figure.querySelector('dt')!
          return { left: rect.left, right: rect.right, labelCut: label.scrollWidth > label.clientWidth + 1 }
        }).sort((a, b) => a.left - b.left)
        return { visible: box.width > 0 && getComputedStyle(button).visibility === 'visible', height: box.height, left: box.left, right: box.right, figures }
      })
      expect(geometry.visible).toBe(true)
      expect(geometry.height).toBeGreaterThanOrEqual(44)
      expect(geometry.left).toBeGreaterThanOrEqual(0)
      expect(geometry.right).toBeLessThanOrEqual(width)
      expect(geometry.figures).toHaveLength(3)
      geometry.figures.forEach((figure, index) => {
        expect(figure.labelCut).toBe(false)
        if (index > 0) expect(figure.left).toBeGreaterThanOrEqual(geometry.figures[index - 1]!.right - 0.5)
      })
    } finally { await page.close() }
  })
})
