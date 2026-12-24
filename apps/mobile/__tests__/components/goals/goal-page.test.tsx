import React from 'react'
import { StyleSheet } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import type { GoalDetailWithMetrics } from '@orbit/shared/types/goal'
import en from '@orbit/shared/i18n/en.json'
import { testI18n } from '@/__tests__/support/i18n'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { GoalPage } from '@/components/goals/goal-page'
import { sharedValues } from '@/test-mocks/react-native-reanimated'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))
vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(), usePathname: () => '/progress/goals/goal-1', useRouter: () => ({ push: vi.fn() }) }))

const api = { goal: createMockGoal({ id: 'goal-1', title: 'Read 12 books' }), history: [] as GoalDetailWithMetrics['goal']['progressHistory'], status: 200, hold: false, detailRequests: 0 }
const metrics = { progressPercentage: 25, velocityPerDay: 0.2, projectedCompletionDate: null, daysToDeadline: null, trackingStatus: 'on_track', habitAdherence: [{ habitId: 'habit-1', habitTitle: 'Read', weeklyCompletionRate: 71.4, monthlyCompletionRate: 60, currentStreak: 3 }] }
let queryClient: QueryClient
let tree: ReactTestRenderer

beforeEach(() => {
  Object.assign(api, { goal: createMockGoal({ id: 'goal-1', title: 'Read 12 books' }), history: [], status: 200, hold: false, detailRequests: 0 })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    if (api.hold) return new Promise<Response>(() => {})
    if (url.pathname === API.goals.detail('goal-1')) {
      api.detailRequests += 1
      return Promise.resolve(api.status === 200 ? Response.json({ goal: { ...api.goal, progressHistory: api.history }, metrics }) : Response.json({ error: 'Server' }, { status: api.status }))
    }
    if (url.pathname === API.goals.list) return Promise.resolve(Response.json({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 1 }))
    return Promise.resolve(Response.json({ error: 'Not stubbed' }, { status: 404 }))
  })
})
afterEach(async () => {
  await renderer.act(() => { tree.unmount() })
  queryClient.clear()
  vi.unstubAllGlobals()
})

const settle = () => renderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
async function open() {
  await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}><GoalPage goalId="goal-1" onBack={vi.fn()} /></QueryClientProvider>) })
  await vi.waitFor(async () => { await settle(); expect(queryClient.isFetching()).toBe(0) })
  await settle()
}
const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
const texts = () => hosts().filter((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children))
const named = (name: string): ReactTestInstance | undefined => hosts().find((node) => typeof node.props.onPress === 'function' && (node.props.accessibilityLabel === name || renderedText(node.props.children) === name))
const pressRow = (title: string) => { (hosts().find((node) => typeof node.props.onPress === 'function' && node.findAll((inner) => String(inner.type) === 'Text' && renderedText(inner.props.children) === title).length > 0)!.props.onPress as () => void)() }

describe('the goal page on the phone', () => {
  it('holds the page as one named skeleton while the goal loads', async () => {
    api.hold = true
    await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}><GoalPage goalId="goal-1" onBack={vi.fn()} /></QueryClientProvider>) })
    expect(hosts().some((node) => node.props.accessibilityLabel === en.progressScreen.loading)).toBe(true)
    expect(texts().join(' ')).not.toContain('Read 12 books')
  })

  it('names the goal, offers to update its progress and opens the menu of the goal', async () => {
    await open()
    expect(texts().join(' ')).toContain('Read 12 books')
    expect(named(en.goals.updateProgress)).toBeDefined()
    expect(named(en.habits.actions.more)).toBeDefined()
  })

  it('draws the steps of the climb readable when no frame of their entrance runs', async () => {
    await open()
    const steps = hosts().filter((node) => node.props.testID === 'goal-step')
    expect(steps.length).toBeGreaterThan(0)
    expect(hosts().filter((node) => 'entering' in node.props), 'a layout entrance can leave a part hidden on Android').toHaveLength(0)
    await renderer.act(() => { for (const value of sharedValues) value.value = 0 })
    for (const step of hosts().filter((node) => node.props.testID === 'goal-step')) {
      const style = StyleSheet.flatten(step.props.style as object) as { opacity: number }
      expect(style.opacity).toBeGreaterThanOrEqual(0.6)
    }
  })

  it('says whether the goal is on pace, and the week of each of its habits', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', linkedHabits: [{ id: 'habit-1', title: 'Read' }] })
    await open()
    expect(texts()).toContain(en.goals.metrics.onTrack)
    expect(texts()).toContain(testI18n.t('goals.metrics.weeklyAdherence', { percent: 71 }))
    expect(texts()).not.toContain(en.goals.progressHistory)
  })

  it('keeps the last three changes with their notes, and opens and closes the rest', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', targetValue: 12, unit: 'books' })
    api.history = [4, 3, 2, 1].map((value) => ({ value, previousValue: value - 1, note: value === 4 ? 'Finished it on the train' : null, createdAtUtc: `2026-12-0${value}T12:00:00Z` }))
    await open()
    const changes = () => new Set(texts().filter((text) => text.startsWith('December '))).size
    expect(changes()).toBe(3)
    expect(texts().some((text) => text.includes('Finished it on the train'))).toBe(true)
    await renderer.act(() => { pressRow(en.common.seeMore) })
    expect(changes()).toBe(4)
    await renderer.act(() => { pressRow(en.common.seeLess) })
    expect(changes()).toBe(3)
  })

  it('offers no manual update for a goal whose progress comes from its habits, and says why', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', isProgressDerived: true, type: 'Streak', linkedHabits: [] })
    await open()
    expect(named(en.goals.updateProgress)).toBeUndefined()
    expect(texts().join(' ')).toContain(testI18n.t('goals.detail.derivedStreak', { count: 0 }))
  })

  it('shows a failed read as an error with a retry that reads the goal again', async () => {
    api.status = 500
    await open()
    expect(texts().join(' ')).not.toContain('Read 12 books')
    const requests = api.detailRequests
    api.status = 200
    await renderer.act(() => { (named(en.progressScreen.retry)!.props.onPress as () => void)() })
    await vi.waitFor(async () => { await settle(); expect(texts().join(' ')).toContain('Read 12 books') })
    expect(api.detailRequests).toBeGreaterThan(requests)
  })

  it('opens the question for a goal that reached its target', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 12, progressPercentage: 100 })
    await open()
    expect(texts().join(' ')).toContain(en.progressScreen.goals.targetReached.replace('|', ' '))
  })
})
