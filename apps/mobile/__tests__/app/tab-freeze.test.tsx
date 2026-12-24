import React, { Profiler } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { motionPresets } from '@orbit/shared/theme'
import { createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { usePathname } from 'expo-router'
import TabLayout from '@/app/(tabs)/_layout'
import TodayScreen from '@/app/(tabs)/index'
import ProfileScreen from '@/app/(tabs)/profile'
import ProgressScreen from '@/app/(tabs)/progress'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import { RootScrollProvider } from '@/components/shell/root-scroll-context'
import { queryClient } from '@/lib/query-client'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { useAuthStore } from '@/stores/auth-store'
import { __setScrollToImpl } from '../../test-mocks/react-native'

const TestRenderer = require('react-test-renderer')

const nav = vi.hoisted(() => ({
  pathname: '/profile',
  pathListeners: new Set<() => void>(),
  focusListeners: new Set<() => void>(),
  screens: {} as Record<string, React.ReactElement>,
}))

vi.mock('expo', async (original) => ({ ...await original<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-device', () => ({ isDevice: true }))
// WHY: the real list hands Hoje its scroll ref, as in habit-row-renders.test.tsx https://vitest.dev/api/vi.html#vi-importactual
vi.mock('react-native-draggable-flatlist', () => vi.importActual('react-native-draggable-flatlist/src/components/DraggableFlatList'))
vi.mock('react-native-reanimated', async () => ({ ...await import('@/test-mocks/react-native-reanimated'), runOnUI: (work: unknown) => work, useAnimatedReaction: () => {} }))
vi.mock('react-native-gesture-handler', async (original) => {
  const actual = await original<typeof import('react-native-gesture-handler')>()
  const { FlatList, ScrollView } = await import('react-native')
  const gesture: unknown = new Proxy({}, { get: () => () => gesture })
  return { ...actual, FlatList, ScrollView, Gesture: { ...actual.Gesture, Pan: () => gesture } }
})
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn(), openAuthSessionAsync: vi.fn(), maybeCompleteAuthSession: vi.fn() }))

vi.mock('expo-router', async () => {
  const { Children, createContext, use, useEffect, useSyncExternalStore } = await import('react')
  const Route = createContext('')
  const pathOf = (name: string) => (name === 'index' ? '/' : `/${name}`)
  const usePathname = () => useSyncExternalStore((listener) => {
    nav.pathListeners.add(listener)
    return () => nav.pathListeners.delete(listener)
  }, () => nav.pathname)

  function Navigator({ children, screenLayout: Layout }: {
    children: React.ReactNode
    screenLayout: (props: { route: { name: string }; children: React.ReactNode }) => React.ReactElement
  }) {
    const pathname = usePathname()
    useEffect(() => { nav.focusListeners.forEach((listener) => listener()) }, [pathname])
    return Children.map(children, (child) => {
      const { name } = (child as React.ReactElement<{ name: string }>).props
      return <Route value={name}><Layout route={{ name }}>{nav.screens[name] ?? null}</Layout></Route>
    })
  }

  function useFocusEffect(effect: () => void | (() => void)) {
    const path = pathOf(use(Route))
    useEffect(() => {
      let focused = false
      let cleanup: void | (() => void)
      const listener = () => {
        if ((nav.pathname === path) === focused) return
        focused = !focused
        if (focused) cleanup = effect()
        else cleanup?.()
      }
      listener()
      nav.focusListeners.add(listener)
      return () => { nav.focusListeners.delete(listener) }
    }, [effect, path])
  }

  const params = {}
  const router = { push: vi.fn(), replace: vi.fn(), setParams: vi.fn(), navigate: (path: string) => {
    nav.pathname = path === '/(tabs)' ? '/' : path
    nav.pathListeners.forEach((listener) => listener())
  } }

  return {
    Tabs: Object.assign(Navigator, { Screen: () => null }),
    useRouter: () => router,
    useLocalSearchParams: () => params,
    useIsFocused: () => nav.pathname === pathOf(use(Route)),
    usePathname,
    useFocusEffect,
  }
})

const fadeMs = Math.max(motionPresets['tab-switch'].enterDuration, motionPresets['tab-switch'].exitDuration)
let profileName = 'Ada'
let habitItems: unknown[] = []
let completionRate = 82
let profileRenders = 0
let requests: string[] = []
let tree: { toJSON: () => unknown; root: import('react-test-renderer').ReactTestInstance; unmount: () => void }

function TabsWithBar() {
  const pathname = usePathname()
  return <PushNotificationsProvider><RootScrollProvider><TabLayout /><DestinationTabBar pathname={pathname} /></RootScrollProvider></PushNotificationsProvider>
}

nav.screens = {
  progress: <ProgressScreen />,
  profile: <Profiler id="profile" onRender={() => { profileRenders += 1 }}><ProfileScreen /></Profiler>,
}

const BODIES: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile({ hasProAccess: true, name: profileName }),
  [API.habits.list]: () => ({ items: habitItems, page: 1, pageSize: 200, totalCount: habitItems.length, totalPages: habitItems.length ? 1 : 0 }),
  [API.notifications.list]: () => ({ items: [], unreadCount: 0 }),
  [API.habits.count]: () => ({ count: habitItems.length }),
  [API.habits.retrospective]: () => ({
    period: 'month',
    metrics: createMockRetrospectiveMetrics({ completionRate }),
    narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
    fromCache: false,
  }),
}

const wait = (ms: number) => TestRenderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)) })
const shownText = () => JSON.stringify(tree.toJSON())
const requestCount = (endpoint: string) => requests.filter((path) => path === endpoint).length
const refetchProfile = () => TestRenderer.act(() => queryClient.refetchQueries({ queryKey: profileKeys.all }))

async function go(pathname: string) {
  await TestRenderer.act(() => {
    nav.pathname = pathname
    nav.pathListeners.forEach((listener) => listener())
  })
}

async function shows(text: string) {
  await vi.waitFor(async () => {
    await wait(0)
    expect(queryClient.isFetching()).toBe(0)
    expect(shownText()).toContain(text)
  })
}

describe('a hidden mobile tab', () => {
  beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    nav.pathname = '/profile'
    profileName = 'Ada'
    habitItems = []
    completionRate = 82
    requests = []
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
      requests.push(path)
      const body = BODIES[path]
      return Promise.resolve(body ? Response.json(body()) : Response.json({ error: 'Not stubbed' }, { status: 404 }))
    })
    useAuthStore.setState({ isAuthenticated: true })
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<QueryClientProvider client={queryClient}><TabsWithBar /></QueryClientProvider>)
    })
    await shows('Ada')
  })

  afterEach(async () => {
    vi.useRealTimers()
    delete nav.screens.index
    await TestRenderer.act(() => { tree.unmount() })
    queryClient.clear()
    useAuthStore.setState({ isAuthenticated: false })
    vi.unstubAllGlobals()
  })

  it('renders 0 times on a profile refetch and shows the new profile on its return', async () => {
    await go('/progress')
    await wait(fadeMs * 2)
    await shows('82%')
    const reads = requestCount(API.profile.get)
    profileRenders = 0
    profileName = 'Grace'

    await refetchProfile()
    await wait(0)

    expect(requestCount(API.profile.get)).toBe(reads + 1)
    expect(profileRenders).toBe(0)

    await go('/profile')
    await shows('Grace')
  })

  it('shows the figure a log changed when Progresso gets focus again', async () => {
    await go('/progress')
    await shows('82%')
    await go('/profile')
    await wait(fadeMs * 2)
    completionRate = 91
    const reads = requestCount(API.habits.retrospective)
    await TestRenderer.act(() => queryClient.invalidateQueries({ queryKey: habitKeys.retrospectivePrefix(), refetchType: 'none' }))
    expect(requestCount(API.habits.retrospective)).toBe(reads)

    await go('/progress')

    await shows('91%')
    expect(requestCount(API.habits.retrospective)).toBe(reads + 1)
  })

  it('returns a frozen Hoje to the top on a Hoje tap from another tab', async () => {
    const offsets: number[] = []
    habitItems = [createMockHabitScheduleItem({ id: 'habit-1', title: 'Read' })]
    nav.screens.index = <TodayScreen />
    await go('/')
    await vi.waitFor(async () => {
      await wait(0)
      expect(tree.root.findAll((node) => node.props.testID === 'habit-list')).not.toHaveLength(0)
    })
    await go('/profile')
    await wait(fadeMs * 2)
    __setScrollToImpl((options) => { offsets.push((options as { y: number }).y) })

    const today = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'nav.today')[0]!
    await TestRenderer.act(() => { (today.props.onPress as () => void)() })

    expect(nav.pathname).toBe('/')
    await vi.waitFor(() => expect(offsets).toContain(0))
  })

  it('stays on screen until its fade ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    await go('/progress')
    await TestRenderer.act(() => { vi.advanceTimersByTime(fadeMs - 1) })
    expect(shownText()).toContain('Ada')

    await TestRenderer.act(() => { vi.advanceTimersByTime(1) })
    expect(shownText()).not.toContain('Ada')

    await go('/profile')
    expect(shownText()).toContain('Ada')
  })

  it('stays live while a route above the tabs covers it', async () => {
    await go('/habits/habit-1')
    await wait(fadeMs * 2)
    profileName = 'Grace'

    await refetchProfile()

    await shows('Grace')
  })
})
