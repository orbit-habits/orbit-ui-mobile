import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ReactTestRenderer, ReactTestRendererJSON, ReactTestInstance } from 'react-test-renderer'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { habitMetricsSchema, type HabitDetail, type HabitMetrics } from '@orbit/shared/types/habit'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { Fact } from '@/components/kit/facts'
import { StatTile } from '@/components/ui/stat-tile'
import { __setWindowDimensions } from '@/test-mocks/react-native'

const TestRenderer = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
type RenderedTree = ReactTestRenderer & { toJSON(): ReactTestRendererJSON | ReactTestRendererJSON[] | null; unmount(): void }
let tree: RenderedTree
vi.mock('@/hooks/use-duplicate-habit', () => ({ useDuplicateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/components/habits/edit-habit-modal', () => ({ EditHabitModal: () => null }))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(true), getStringAsync: vi.fn().mockResolvedValue('') }))
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: translate, i18n: { language: mocks.language } }),
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useIsFocused: () => true }))
vi.mock('@/app/(tabs)/use-today-date', () => ({ useCurrentDate: () => '2026-08-29' }))
vi.mock('@/components/shell/flow-shell', () => ({ FlowShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/ui/stat-tile', async (original) => ({
  ...(await original<typeof import('@/components/ui/stat-tile')>()),
  StatTile: vi.fn((props: React.ComponentProps<typeof StatTile>) => React.createElement('StatTile', { ...props })),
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
  cleanDays: null as number | null,
}))

function translate(key: string): string {
  const catalog = mocks.language === 'pt-BR' ? ptBR : en
  const value = key.split('.').reduce<unknown>((branch, part) =>
    typeof branch === 'object' && branch !== null ? Reflect.get(branch, part) : undefined, catalog)
  return typeof value === 'string' ? value : key
}

vi.mock('@/hooks/use-habit-queries', () => ({
  useHabitDetail: () => ({ data: mocks.detail, isLoading: false, isError: false }),
  useHabitLogs: () => ({ data: mocks.logs, isError: mocks.logs === undefined, refetch: mocks.refetchLogs }),
  useHabitMetrics: () => ({ data: mocks.metrics, isLoading: mocks.loading, isError: mocks.error, refetch: mocks.refetchMetrics }),
  useHabits: () => ({ data: { habitsById: new Map(mocks.detail && mocks.cleanDays !== null ? [[mocks.detail.id, createMockHabit({ id: mocks.detail.id, isBadHabit: true, cleanDays: mocks.cleanDays })]] : []), topLevelHabits: [] }, isLoading: false, isError: false }),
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
})

afterEach(() => {
  TestRenderer.act(() => tree.unmount())
  vi.mocked(StatTile).mockClear()
  __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
})

function renderScreen() {
  TestRenderer.act(() => { tree = TestRenderer.create(<HabitDetailScreen habitId="habit-1" />) })
  return tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'habit-detail-stat-card')
}

function rowTexts(card: ReactTestInstance) {
  return card.findAll((node) => node.type === Fact).map((fact) => [fact.props.label as string, fact.props.value as string])
}

describe('habit detail stat card (mobile)', () => {
  it.each(['en', 'pt-BR'])('renders one card with three rows in %s', (language) => {
    mocks.language = language
    const cards = renderScreen()
    expect(cards).toHaveLength(1)
    expect(rowTexts(cards[0]!)).toEqual([
      [translate('habits.detail.currentStreak'), '2'],
      [translate('habits.detail.longestStreak'), '4'],
      [translate('habits.detail.monthlyRate'), '75%'],
    ])
    expect(StatTile).not.toHaveBeenCalled()
  })

  it('uses Sem deslize for an avoid habit in Portuguese', () => {
    mocks.language = 'pt-BR'
    mocks.detail = { ...makeHabitDetail(), isBadHabit: true, children: [] }
    const cards = renderScreen()
    expect(cards).toHaveLength(1)
    expect(rowTexts(cards[0]!)[0]).toEqual(['Sem deslize', '2'])
  })

  it('shows the clean days of an avoid habit at the top and in the card', () => {
    mocks.language = 'en'
    mocks.cleanDays = 10
    mocks.detail = { ...makeHabitDetail(), isBadHabit: true, children: [] }
    const cards = renderScreen()
    expect(rowTexts(cards[0]!)[0]).toEqual(['Days free', '10'])
    mocks.cleanDays = null
  })

  it('shows no figure, and a way to try again, when the figures did not load', () => {
    mocks.error = true
    const card = renderScreen()[0]!
    expect(rowTexts(card).map(([, value]) => value)).toEqual(['-', '-', '-'])
    const retry = card.findAll((node) => node.props.label === en.habits.detail.retry && typeof node.props.onClick === 'function')[0]!
    TestRenderer.act(() => { (retry.props.onClick as () => void)() })
    expect(mocks.refetchMetrics).toHaveBeenCalledOnce()
  })

  it('offers to try again when the activity did not load', () => {
    mocks.logs = undefined
    renderScreen()
    expect(JSON.stringify(tree.toJSON())).toContain(en.habits.detail.logsError)
    const retry = tree.root.findAll((node) => node.props.label === en.habits.detail.retry && typeof node.props.onClick === 'function')[0]!
    TestRenderer.act(() => { (retry.props.onClick as () => void)() })
    expect(mocks.refetchLogs).toHaveBeenCalledOnce()
  })

  it('names the card as one busy progress bar while the figures load, and keeps the three names', () => {
    mocks.loading = true
    const [card] = renderScreen()
    expect(card!.props.accessible).toBe(true)
    expect(card!.props.accessibilityRole).toBe('progressbar')
    expect(card!.props.accessibilityLabel).toBe(translate('common.loading'))
    expect(rowTexts(card!)).toEqual([
      [translate('habits.detail.currentStreak'), '...'],
      [translate('habits.detail.longestStreak'), '...'],
      [translate('habits.detail.monthlyRate'), '...'],
    ])
    expect(StatTile).not.toHaveBeenCalled()
  })

  it('opens the history from the figures', () => {
    const [card] = renderScreen()
    const opener = card!.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === translate('habits.detail.history') && typeof node.props.onPress === 'function')[0]!
    TestRenderer.act(() => { (opener.props.onPress as () => void)() })
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === translate('habits.detail.previousMonth')).length).toBeGreaterThan(0)
  })

  it.each(['en', 'pt-BR'])('shows the days and the record of a habit to avoid that has no slip yet in %s', (language) => {
    mocks.language = language
    mocks.detail = { ...makeHabitDetail(), isBadHabit: true, children: [] }
    mocks.metrics = habitMetricsSchema.parse({ currentStreak: 113, longestStreak: 113, weeklyCompletionRate: 100, monthlyCompletionRate: 100, totalCompletions: 0, lastCompletedDate: null })
    const [card] = renderScreen()
    expect(rowTexts(card!)).toEqual([
      [translate('habits.detail.daysFree'), '113'],
      [translate('habits.detail.longestStreak'), '113'],
      [translate('habits.detail.monthlyRate'), '100%'],
    ])
  })

  it('shows a dash and never 0% for a habit to avoid that has not started', () => {
    mocks.detail = { ...makeHabitDetail(), isBadHabit: true, children: [] }
    mocks.metrics = habitMetricsSchema.parse({ currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null, hasRate: false })
    const [card] = renderScreen()
    expect(rowTexts(card!)[2]).toEqual([translate('habits.detail.monthlyRate'), '-'])
  })

  it.each(['missing', 'empty'])('keeps the three figures, with 0, 0 and a dash, for %s metrics', (state) => {
    if (state === 'missing') mocks.metrics = undefined
    if (state === 'empty') mocks.metrics = { ...mocks.metrics!, totalCompletions: 0 }
    renderScreen()
    const texts = tree.root.findAll((node) => String(node.type) === 'Text').map((node) => node.props.children)
    expect(texts.filter((text) => text === '0').length).toBeGreaterThanOrEqual(2)
    expect(texts).toContain('-')
  })

  it('shows the figures under the sub-habits of a habit that has some, and they open the history', () => {
    mocks.detail = makeHabitDetail()
    const [card] = renderScreen()
    expect(rowTexts(card!)).toEqual([
      [translate('habits.detail.currentStreak'), '2'],
      [translate('habits.detail.longestStreak'), '4'],
      [translate('habits.detail.monthlyRate'), '75%'],
    ])
    const list = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'detail-children')[0]!
    const order = tree.root.findAll((node) => typeof node.type === 'string' && (node === list || node === card))
    expect(order[0]).toBe(list)
    const opener = card!.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === translate('habits.detail.history') && typeof node.props.onPress === 'function')[0]!
    TestRenderer.act(() => { (opener.props.onPress as () => void)() })
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === translate('habits.detail.previousMonth')).length).toBeGreaterThan(0)
  })
})
