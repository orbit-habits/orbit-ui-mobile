import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { HabitList } from '@/components/habit-list'
import { HabitRow, type HabitRowProps } from '@/components/habits/habit-row'
import { testI18n } from '@/__tests__/support/i18n'
import { configCache } from '@/lib/config-cache'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useAuthStore } from '@/stores/auth-store'

const renders = vi.hoisted(() => ({ rows: [] as string[], cells: [] as string[] }))
vi.mock('expo-crypto', () => ({ randomUUID: () => '22222222-2222-4222-8222-222222222222' }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }), useIsFocused: () => true }))
vi.mock('react-i18next', async (importOriginal) => importOriginal<typeof import('react-i18next')>())
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>()
  const { createElement, Fragment } = await import('react')
  return { ...actual, InteractionManager: undefined, LogBox: { ignoreLogs: () => {} }, FlatList: (props: React.ComponentProps<typeof actual.FlatList>) => createElement(actual.FlatList, props,
    Array.from(props.data ?? []).map((item, index) => createElement(Fragment, { key: props.keyExtractor?.(item, index) },
      props.renderItem?.({ item, index, separators: { highlight: () => {}, unhighlight: () => {}, updateProps: () => {} } })))) }
})
// WHY: the shared list double gives each cell a new drag function, which the real list keeps: https://github.com/computerjazz/react-native-draggable-flatlist/blob/v4.0.3/src/components/RowItem.tsx
vi.mock('react-native-draggable-flatlist', () => vi.importActual('react-native-draggable-flatlist/src/components/DraggableFlatList'))
vi.mock('react-native-reanimated', async () => ({ ...await import('@/test-mocks/react-native-reanimated'),
  runOnUI: (work: unknown) => work, useAnimatedReaction: () => {} }))
vi.mock('react-native-gesture-handler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native-gesture-handler')>()
  const { FlatList, ScrollView } = await import('react-native')
  const gesture: unknown = new Proxy({}, { get: () => () => gesture })
  return { ...actual, FlatList, ScrollView, Gesture: { ...actual.Gesture, Pan: () => gesture } }
})
vi.mock('@/components/habits/habit-row-model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/habits/habit-row-model')>()
  return { ...actual, buildHabitRowAccessibilityLabel: (input: Parameters<typeof actual.buildHabitRowAccessibilityLabel>[0]) => {
    renders.rows.push(input.title)
    return actual.buildHabitRowAccessibilityLabel(input)
  } }
})
vi.mock('@/components/motion/habit-list-row', async (importOriginal) => {
  const { HabitListMotionRow } = await importOriginal<typeof import('@/components/motion/habit-list-row')>()
  return { HabitListMotionRow: (props: React.ComponentProps<typeof HabitListMotionRow>) => {
    renders.cells.push(props.id)
    return <HabitListMotionRow {...props} />
  } }
})

const TODAY = '2026-09-12'
const habit = (id: string, position: number) => createMockHabitScheduleItem({ id, title: id, position, dueDate: TODAY, scheduledDates: [TODAY] })

function createDay(logged: ReadonlySet<string>) {
  const served = (id: string, position: number) => ({ ...habit(id, position), isCompleted: logged.has(id), isLoggedInRange: logged.has(id) })
  return [
    { ...served('parent', 0), hasSubHabits: true, children: [{ ...served('sub', 0), children: [], hasSubHabits: false }] },
    ...Array.from({ length: 18 }, (_, index) => served(`root-${index + 1}`, index + 1)),
  ]
}

function stubApi(id: string, logged: Set<string>) {
  const page = (items: ReturnType<typeof createDay>) => Response.json({ items, totalCount: items.length, totalPages: 1, page: 1, pageSize: 200 })
  const routes: Record<string, () => Response> = {
    [`GET ${API.profile.get}`]: () => Response.json(createMockProfile({ language: 'en', timeZone: 'UTC' })),
    [`GET ${API.config.get}`]: () => Response.json(createMockConfigResponse()),
    [`GET ${API.habits.count}`]: () => Response.json({ count: 20 }),
    [`GET ${API.habits.list}`]: () => page(createDay(logged)),
    [`POST ${API.habits.log(id)}`]: () => {
      logged.add(id)
      return Response.json({ logId: `log-${id}`, isFirstCompletionToday: false, currentStreak: 1 })
    },
  }
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    const route = `${init?.method ?? 'GET'} ${new URL(input).pathname}`
    const respond = routes[route]
    return respond ? Promise.resolve(respond()) : Promise.reject(new Error(`Unexpected request: ${route}`))
  })
}

let tree: TestRenderer.ReactTestRenderer
let client: QueryClient

afterEach(async () => {
  await act(() => tree.unmount())
  client.clear()
  configCache.setAccount(null)
  await clearAllTokens()
  useAuthStore.setState({ user: null, sessionPhase: 'signed-out', isAuthenticated: false })
  vi.useRealTimers()
})

async function settle() {
  for (let tick = 0; tick < 25; tick += 1) await act(async () => { await vi.advanceTimersByTimeAsync(100) })
}

function row(id: string) {
  const rows = tree.root.findAll((node) => node.type === (HabitRow as unknown as { type: React.ElementType }).type)
  return rows.map((node) => node.props as unknown as HabitRowProps).find((props) => props.habit.id === id)!
}

it.each([
  { view: 'today', id: 'root-9', changed: ['root-9'] },
  { view: 'today', id: 'sub', changed: ['parent', 'sub'] },
  { view: 'all', id: 'root-9', changed: ['root-9'] },
  { view: 'all', id: 'sub', changed: ['parent', 'sub'] },
] as const)('renders only the changed rows of 20 when $id is logged in the $view view', async ({ view, id, changed }) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback))
  vi.setSystemTime(new Date(`${TODAY}T09:00:00Z`))
  await testI18n.changeLanguage('en')
  configCache.setAccount('render-account')
  const logged = new Set<string>()
  stubApi(id, logged)
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'render-account', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const filters = view === 'today' ? { dateFrom: TODAY, dateTo: TODAY, includeOverdue: true } : {}
  await act(() => {
    tree = TestRenderer.create(<I18nextProvider i18n={testI18n}><QueryClientProvider client={client}>
      <HabitList view={view} filters={filters} showCompleted onCreatePress={vi.fn()} />
    </QueryClientProvider></I18nextProvider>)
  })
  await settle()
  renders.rows.length = 0
  renders.cells.length = 0

  await act(() => { row(id).actions!.onLog!() })
  await settle()

  expect(row(id).habit.isLoggedInRange).toBe(true)
  expect([...new Set(renders.cells)].sort((left, right) => left.localeCompare(right))).toEqual(changed)
  expect(renders.rows.length).toBeLessThanOrEqual(3)
  expect(renders.cells.length).toBeLessThanOrEqual(3)
})
