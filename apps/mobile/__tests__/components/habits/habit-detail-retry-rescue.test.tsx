import React from 'react'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { API } from '@orbit/shared/api'
import { createMockRescheduleSuggestion } from '@orbit/shared/__tests__/factories'
import { makeEnrichedHabitDetail, makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { newHabitDetailClient, renderHabitDetail, requests, server, settle, startHabitDetailApi, stopHabitDetailApi, unexpectedRequests, writeRequests } from '@/__tests__/support/habit-detail-api'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { AppToast } from '@/components/ui/app-toast'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'
import { useHabits } from '@/hooks/use-habit-queries'

vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }), useIsFocused: () => true, useFocusEffect: () => {} }))

interface SeenCall {
  method: string
  path: string
  dateFrom: string | null
}

type CustomRoute = (method: string, url: URL) => Response | Promise<Response> | null

const calls: SeenCall[] = []
const localTrees: ReactTestRenderer[] = []
const noCustomRoute: CustomRoute = (_method, _url) => null
let customRoute: CustomRoute = noCustomRoute

function deferredResponse() {
  let reply!: (response: Response) => void
  const promise = new Promise<Response>((resolve) => { reply = resolve })
  return { promise, reply }
}

function openRescue() {
  server.logs = []
  server.metrics = { ...server.metrics, currentStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 40, lastCompletedDate: '2026-08-20' }
  server.dated = [makeHabitScheduleItem({ isOverdue: true })]
}

const quotaFailure = () => Response.json({ error: 'Try again later', errorCode: 'AI_PROVIDER_QUOTA_EXHAUSTED' }, { status: 424 })
const suggestionOk = () => Response.json({
  suggestion: createMockRescheduleSuggestion({ frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-08-30', dueTime: null, days: [], rationale: 'Try tomorrow' }),
  fromCache: false,
})

const rescueProposals = (root: ReactTestInstance) =>
  root.findAll((node) => typeof node.type === 'string' && node.props.role === 'group' && node.props.accessibilityLabel === 'habits.form.proposedByAi')

const pillByText = (root: ReactTestInstance, text: string) =>
  root.findAllByType(PillButton).find((node) => node.props.children === text || node.props.label === text)

const nativeButton = (button: ReactTestInstance) =>
  button.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button')[0]!

const childToggle = (tree: ReactTestRenderer) =>
  tree.root.findAll((node) => node.props.testID === 'detail-children')[0]!
    .findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && node.props.accessibilityRole === 'checkbox')[0]!

const toasts = (root: ReactTestInstance) =>
  root.findAll((node) => typeof node.type === 'string' && String(node.props.testID).startsWith('toast-') && node.props.testID !== 'toast-content-frame')

async function pressPill(root: ReactTestInstance, text: string) {
  const button = pillByText(root, text)!
  await act(async () => {
    ;(button.props.onClick as () => void)()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function FullListProbe() {
  useHabits({})
  return null
}

async function mountDetail({ habitId = 'habit-1', date, probe = false, client = newHabitDetailClient() }: { habitId?: string; date?: string; probe?: boolean; client?: QueryClient } = {}) {
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        {probe ? <FullListProbe /> : null}
        <HabitDetailScreen habitId={habitId} date={date} />
        <AppToast />
      </QueryClientProvider>,
    )
    await Promise.resolve()
  })
  localTrees.push(tree)
  return { tree, client }
}

beforeEach(async () => {
  await startHabitDetailApi('2026-08-29T12:00:00Z')
  calls.length = 0
  customRoute = noCustomRoute
  const baseFetch = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
    calls.push({ method, path: url.pathname, dateFrom: url.searchParams.get('dateFrom') })
    const custom = customRoute(method, url)
    if (custom) {
      requests.push({ method, path: url.pathname, body })
      return Promise.resolve(custom)
    }
    if (method === 'PUT' && /^\/api\/habits\/[^/]+$/.test(url.pathname)) {
      requests.push({ method, path: url.pathname, body })
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    return baseFetch(input, init)
  })
})

afterEach(async () => {
  await act(() => { for (const tree of localTrees.splice(0)) tree.unmount() })
  await stopHabitDetailApi()
  expect(unexpectedRequests).toEqual([])
})

it('sends one request on reschedule suggestion retry and loads the suggested plan', async () => {
  openRescue()
  const retryGate = deferredResponse()
  let suggestionReads = 0
  customRoute = (method, url) => {
    if (method !== 'GET' || url.pathname !== API.habits.rescheduleSuggestion('habit-1')) return null
    suggestionReads += 1
    return suggestionReads === 1 ? quotaFailure() : retryGate.promise
  }

  const { tree, client } = await renderHabitDetail()
  expect(calls.filter((call) => call.path === API.habits.rescheduleSuggestion('habit-1'))).toHaveLength(1)
  expect(renderedText(tree.root)).toContain('habits.detail.rescheduleError')
  expect(pillByText(tree.root, 'habits.detail.rescheduleAccept')).toBeUndefined()

  const retryButton = pillByText(tree.root, 'habits.reschedule.suggestDate')!
  expect(nativeButton(retryButton).props.accessibilityState).toMatchObject({ busy: false })
  expect(retryButton.findAllByType(OrbitMascot).map((node) => [node.props.size, node.props.reading])).toEqual([[16, false]])

  await pressPill(tree.root, 'habits.reschedule.suggestDate')
  await vi.waitFor(() => expect(calls.filter((call) => call.path === API.habits.rescheduleSuggestion('habit-1'))).toHaveLength(2))
  expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'rescue-loading-skeleton')).toHaveLength(1)

  retryGate.reply(suggestionOk())
  await settle(client)
  expect(calls.filter((call) => call.path === API.habits.rescheduleSuggestion('habit-1'))).toHaveLength(2)
  expect(renderedText(tree.root)).not.toContain('habits.detail.rescheduleError')
  expect(renderedText(tree.root)).toContain('Try tomorrow')
  expect(pillByText(tree.root, 'habits.detail.rescheduleAccept')).toBeDefined()
})

it.each(['initial', 'retry'] as const)('dismisses a pending rescue proposal during %s without sending another read', async (phase) => {
  openRescue()
  const pending = deferredResponse()
  let suggestionReads = 0
  customRoute = (method, url) => {
    if (method !== 'GET' || url.pathname !== API.habits.rescheduleSuggestion('habit-1')) return null
    suggestionReads += 1
    if (phase === 'initial') return pending.promise
    return suggestionReads === 1 ? quotaFailure() : pending.promise
  }

  const { tree, client } = phase === 'initial' ? await mountDetail() : await renderHabitDetail()
  await vi.waitFor(() => expect(tree.root.findAll((node) => node.props.testID === 'habit-detail-content').length).toBeGreaterThan(0))
  await vi.waitFor(() => expect(calls.filter((call) => call.path === API.habits.rescheduleSuggestion('habit-1'))).toHaveLength(1))

  if (phase === 'retry') {
    await settle(client)
    await pressPill(tree.root, 'habits.reschedule.suggestDate')
    await vi.waitFor(() => expect(calls.filter((call) => call.path === API.habits.rescheduleSuggestion('habit-1'))).toHaveLength(2))
  } else {
    expect(tree.root.findAll((node) => node.props.testID === 'rescue-loading-skeleton').length).toBeGreaterThan(0)
  }

  await pressPill(tree.root, 'habits.reschedule.dismiss')
  expect(rescueProposals(tree.root)).toHaveLength(0)
  expect(renderedText(tree.root)).toContain('habits.detail.orbit.slippingLine')

  pending.reply(suggestionOk())
  await settle(client)
  expect(rescueProposals(tree.root)).toHaveLength(0)
  expect(calls.filter((call) => call.path === API.habits.rescheduleSuggestion('habit-1'))).toHaveLength(phase === 'initial' ? 1 : 2)
})

it('sends the habit update, closes the proposal and shows no error when the plan is accepted', async () => {
  openRescue()
  customRoute = (method, url) => method === 'GET' && url.pathname === API.habits.rescheduleSuggestion('habit-1') ? suggestionOk() : null

  const { tree, client } = await renderHabitDetail()
  expect(renderedText(tree.root)).toContain('Sun, Aug 30')
  await pressPill(tree.root, 'habits.detail.rescheduleAccept')
  await settle(client)

  expect(writeRequests()).toEqual([
    { method: 'PUT', path: '/api/habits/habit-1', body: { title: 'Read', isBadHabit: false, emoji: null, dueDate: '2026-08-30', frequencyUnit: 'Day', frequencyQuantity: 1 } },
  ])
  expect(rescueProposals(tree.root)).toHaveLength(0)
  expect(toasts(tree.root)).toHaveLength(0)
  expect(renderedText(tree.root)).not.toContain('habits.detail.rescheduleWriteError')
})

it('shows the reschedule error toast and keeps the proposal open when the habit update fails', async () => {
  openRescue()
  customRoute = (method, url) => {
    if (method === 'GET' && url.pathname === API.habits.rescheduleSuggestion('habit-1')) return suggestionOk()
    if (method === 'PUT' && url.pathname === API.habits.update('habit-1')) return Response.json({ error: 'Reschedule failed' }, { status: 500 })
    return null
  }

  const { tree, client } = await renderHabitDetail()
  await pressPill(tree.root, 'habits.detail.rescheduleAccept')
  await settle(client)

  expect(writeRequests()).toEqual([
    { method: 'PUT', path: '/api/habits/habit-1', body: { title: 'Read', isBadHabit: false, emoji: null, dueDate: '2026-08-30', frequencyUnit: 'Day', frequencyQuantity: 1 } },
  ])
  expect(renderedText(tree.root)).toContain('habits.detail.rescheduleWriteError')
  expect(rescueProposals(tree.root)).toHaveLength(1)
  expect(pillByText(tree.root, 'habits.detail.rescheduleAccept')).toBeDefined()
})

it('shows no error on the new habit when an old accepted plan fails after switching habits', async () => {
  openRescue()
  const writeGate = deferredResponse()
  customRoute = (method, url) => {
    if (method === 'GET' && url.pathname === API.habits.rescheduleSuggestion('habit-1')) return suggestionOk()
    if (method === 'PUT' && url.pathname === API.habits.update('habit-1')) return writeGate.promise
    return null
  }

  const { tree, client } = await renderHabitDetail()
  await pressPill(tree.root, 'habits.detail.rescheduleAccept')
  await vi.waitFor(() => expect(writeRequests()).toHaveLength(1))

  server.detail = { ...makeHabitDetail(), id: 'habit-2', title: 'Walk' }
  server.dated = [makeHabitScheduleItem({ isOverdue: true }), makeHabitScheduleItem({ id: 'habit-2', title: 'Walk', isOverdue: true })]
  await act(async () => {
    tree.update(
      <QueryClientProvider client={client}>
        <HabitDetailScreen habitId="habit-2" />
        <AppToast />
      </QueryClientProvider>,
    )
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(renderedText(tree.root)).toContain('Walk'))

  writeGate.reply(Response.json({ error: 'Write failed' }, { status: 500 }))
  await settle(client)
  expect(toasts(tree.root)).toHaveLength(0)
  expect(renderedText(tree.root)).not.toContain('habits.detail.rescheduleWriteError')
  expect(rescueProposals(tree.root)).toHaveLength(1)
})

it('refetches the habit detail on load retry after an initial detail failure', async () => {
  let detailReads = 0
  customRoute = (method, url) => {
    if (method !== 'GET' || url.pathname !== API.habits.get('habit-1')) return null
    detailReads += 1
    return detailReads === 1 ? Response.json({ error: 'Detail unavailable' }, { status: 500 }) : null
  }

  const { tree, client } = await mountDetail()
  await settle(client)
  expect(calls.filter((call) => call.path === API.habits.get('habit-1'))).toHaveLength(1)
  expect(renderedText(tree.root)).toContain('habits.detail.loadError')

  await pressPill(tree.root, 'habits.detail.retry')
  await settle(client)
  expect(calls.filter((call) => call.path === API.habits.get('habit-1'))).toHaveLength(2)
  expect(renderedText(tree.root)).not.toContain('habits.detail.loadError')
  expect(renderedText(tree.root)).toContain('Read')
})

it('refetches only the dated list on day retry and restores child completion', async () => {
  let dayReads = 0
  customRoute = (method, url) => {
    if (method !== 'GET' || url.pathname !== API.habits.list || url.searchParams.get('dateFrom') !== '2026-08-28') return null
    dayReads += 1
    return dayReads === 1 ? Response.json({ error: 'Day list unavailable' }, { status: 500 }) : null
  }

  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  expect(renderedText(tree.root)).toContain('habits.detail.dayHabitsLoadError')
  expect(childToggle(tree).props.accessibilityState).toMatchObject({ disabled: true })

  const beforeRetry = calls.length
  await pressPill(tree.root, 'habits.detail.retry')
  await settle(client)

  expect(calls.slice(beforeRetry)).toEqual([{ method: 'GET', path: '/api/habits', dateFrom: '2026-08-28' }])
  expect(renderedText(tree.root)).not.toContain('habits.detail.dayHabitsLoadError')
  expect(childToggle(tree).props.accessibilityState).toMatchObject({ disabled: false })
})

it.each([false, true])('renders detail while the full list is pending and rejected with no full list refetch, legacy=%s', async (legacy) => {
  server.detail = legacy ? makeHabitDetail() : makeEnrichedHabitDetail()
  const fullLists = () => calls.filter((call) => call.path === API.habits.list && call.dateFrom === null)

  if (!legacy) {
    await renderHabitDetail()
    expect(fullLists()).toHaveLength(0)
    calls.length = 0
  }

  const fullListGate = deferredResponse()
  customRoute = (method, url) => method === 'GET' && url.pathname === API.habits.list && !url.searchParams.has('dateFrom') ? fullListGate.promise : null

  const { tree, client } = await mountDetail({ probe: !legacy })
  await vi.waitFor(() => expect(tree.root.findAll((node) => node.props.testID === 'habit-detail-content').length).toBeGreaterThan(0))
  await vi.waitFor(() => expect(fullLists()).toHaveLength(1))
  expect(renderedText(tree.root)).toContain('Read')

  fullListGate.reply(Response.json({ error: 'Full list unavailable' }, { status: 500 }))
  await settle(client)
  expect(renderedText(tree.root)).toContain('Read')
  expect(renderedText(tree.root)).not.toContain('habits.detail.loadError')
  expect(fullLists()).toHaveLength(1)
})
