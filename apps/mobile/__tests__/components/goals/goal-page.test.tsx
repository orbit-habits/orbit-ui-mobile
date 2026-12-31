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
import { usePageComposerSlot } from '@/stores/page-composer-slot'
import { sharedValues } from '@/test-mocks/react-native-reanimated'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))
vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(), usePathname: () => '/progress/goals/goal-1', useRouter: () => ({ push: vi.fn() }) }))

const api = { goal: createMockGoal({ id: 'goal-1', title: 'Read 12 books' }), history: [] as GoalDetailWithMetrics['goal']['progressHistory'], status: 200, hold: false, refuse: false, detailRequests: 0, listed: false, sent: [] as unknown[] }
const metrics = { progressPercentage: 25, velocityPerDay: 0.2, projectedCompletionDate: null, daysToDeadline: null, trackingStatus: 'on_track', habitAdherence: [{ habitId: 'habit-1', habitTitle: 'Read', weeklyCompletionRate: 71.4, monthlyCompletionRate: 60, currentStreak: 3 }] }
let queryClient: QueryClient
let tree: ReactTestRenderer

beforeEach(() => {
  Object.assign(api, { goal: createMockGoal({ id: 'goal-1', title: 'Read 12 books' }), history: [], status: 200, hold: false, refuse: false, detailRequests: 0, listed: false, sent: [] })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    if (api.hold) return new Promise<Response>(() => {})
    if (url.pathname === API.goals.progress('goal-1')) {
      const body = JSON.parse(init?.body as string) as { currentValue: number }
      api.sent.push(body)
      if (api.refuse) return Promise.resolve(Response.json({ error: 'Server' }, { status: 500 }))
      api.goal = { ...api.goal, currentValue: body.currentValue }
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    if (url.pathname === API.goals.detail('goal-1')) {
      api.detailRequests += 1
      return Promise.resolve(api.status === 200 ? Response.json({ goal: { ...api.goal, progressHistory: api.history }, metrics }) : Response.json({ error: 'Server' }, { status: api.status }))
    }
    if (url.pathname === API.goals.list) return Promise.resolve(Response.json({ items: api.listed ? [api.goal] : [], page: 1, pageSize: 200, totalCount: api.listed ? 1 : 0, totalPages: 1 }))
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
  await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}><GoalPage goalId="goal-1" onBack={vi.fn()} backLabel="Back to Goals" /></QueryClientProvider>) })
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
    await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}><GoalPage goalId="goal-1" onBack={vi.fn()} backLabel="Back to Goals" /></QueryClientProvider>) })
    expect(hosts().some((node) => node.props.accessibilityLabel === en.progressScreen.loading)).toBe(true)
    expect(texts().join(' ')).not.toContain('Read 12 books')
    expect(usePageComposerSlot.getState().slot, 'the message field comes with the goal, so a failure moves nothing').toBe('none')
  })

  it('names the goal, offers to update its progress and opens the menu of the goal', async () => {
    await open()
    expect(texts().join(' ')).toContain('Read 12 books')
    expect(named(en.goals.updateProgress)).toBeDefined()
    expect(named(en.habits.actions.more)).toBeDefined()
  })

  it('shows the steps at full height and opacity from the first frame', async () => {
    await open()
    const steps = hosts().filter((node) => node.props.testID === 'goal-step')
    expect(steps.length).toBeGreaterThan(0)
    expect(hosts().filter((node) => 'entering' in node.props), 'a layout entrance can leave a part hidden on Android').toHaveLength(0)
    await renderer.act(() => { for (const value of sharedValues) value.value = 0 })
    for (const step of hosts().filter((node) => node.props.testID === 'goal-step')) {
      const style = StyleSheet.flatten(step.props.style as object) as { opacity?: number; transform?: unknown; height: number }
      expect(style.opacity ?? 1).toBe(1)
      expect(style.transform).toBeUndefined()
      expect(style.height).toBeGreaterThan(0)
    }
  })

  it('says whether the goal is on pace, and the week of each of its habits', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', linkedHabits: [{ id: 'habit-1', title: 'Read' }] })
    await open()
    expect(texts()).toContain(en.goals.metrics.onTrack)
    expect(texts()).toContain('Weekly rate: 71%')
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
    expect(texts()).toContain(en.progressScreen.goalError)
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

  it('changes the value by one tap, sends one request at a time and ends on the last value', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 3, targetValue: 12, progressPercentage: 25 })
    await open()
    const tap = (name: string) => renderer.act(() => { (named(name)!.props.onPress as () => void)() })
    await tap(en.goals.detail.increase)
    await tap(en.goals.detail.increase)
    await tap(en.goals.detail.decrease)
    expect(texts()).toContain('4')
    await vi.waitFor(async () => { await settle(); expect(api.sent.at(-1)).toEqual({ currentValue: 4 }) })
  })

  it('says that the last step did not save, after the target page closes', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 11, targetValue: 12, progressPercentage: 92 })
    api.refuse = true
    await open()
    await renderer.act(() => { (named(en.goals.detail.increase)!.props.onPress as () => void)() })
    await vi.waitFor(async () => { await settle(); expect(api.sent).toHaveLength(1); expect(texts().join(' ')).toContain(en.toast.errors.server) })
    expect(texts()).toContain('11')
  })

  it('takes an amount with a comma, and steps from it', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 3, targetValue: 12, progressPercentage: 25 })
    await open()
    await renderer.act(() => { (named(en.goals.updateProgress)!.props.onPress as () => void)() })
    const field = () => hosts().find((node) => String(node.type) === 'TextInput' && node.props.accessibilityLabel === en.goals.form.progressQuestion)!
    await renderer.act(() => { (field().props.onChangeText as (text: string) => void)('2,5') })
    await renderer.act(() => { (named(en.goals.form.targetMore)!.props.onPress as () => void)() })
    expect(field().props.value).toBe('3.5')
  })

  it('says the year of a deadline in another year', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', deadline: '2099-01-10' })
    await open()
    expect(texts()).toContain('January 10, 2099')
  })

  it('says that the saved data shows when the details of a listed goal do not load', async () => {
    api.status = 500
    api.listed = true
    await open()
    await vi.waitFor(async () => { await settle(); expect(texts().join(' ')).toContain('Read 12 books') })
    expect(texts()).toContain(en.goals.detail.loadError)
  })

  it('asks before it drops a changed value, and says that a value over the target is capped', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 3, targetValue: 12, progressPercentage: 25 })
    await open()
    await renderer.act(() => { (named(en.goals.updateProgress)!.props.onPress as () => void)() })
    const field = hosts().find((node) => String(node.type) === 'TextInput' && node.props.accessibilityLabel === en.goals.form.progressQuestion)!
    await renderer.act(() => { (field.props.onChangeText as (text: string) => void)('40') })
    expect(texts()).toContain(en.goals.form.progressExceedsTarget)
    await renderer.act(() => { (named(en.habits.flow.close)!.props.onPress as () => void)() })
    expect(texts().join(' ')).toContain(en.common.discardChangesTitle)
  })
})
