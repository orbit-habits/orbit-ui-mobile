import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockProactiveItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { formatAPIDateInTimeZone } from '@orbit/shared/utils'
import type { ProactiveItem } from '@orbit/shared/types'
import type { Profile } from '@orbit/shared/types/profile'
import { StyleSheet, Text, View } from 'react-native'
import { useAuthStore } from '@/stores/auth-store'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { createTokensV2 } from '@/lib/theme'
import { TodayAstra } from '@/components/today/today-astra'
import { Shell412 } from '@/components/shell/shell-412'

interface TodayAstraMocks {
  item: ProactiveItem | null
  openedIds: string[]
  navigateProgress: ReturnType<typeof vi.fn<(id: string) => void>>
  profile: Partial<Profile>
  isOnline: boolean
}

const mocks = vi.hoisted((): TodayAstraMocks => ({
  item: null,
  openedIds: [],
  navigateProgress: vi.fn(),
  profile: { timeZone: 'UTC' },
  isOnline: true,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { days: number }) => (values ? `${key}:${values.days}` : key),
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}))
vi.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mocks.navigateProgress }),
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}))
vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: () => () => {},
    fetch: () => Promise.resolve({ isConnected: mocks.isOnline, isInternetReachable: mocks.isOnline }),
  },
}))

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
type ReactTestRenderer = import('react-test-renderer').ReactTestRenderer

const tokens = createTokensV2('purple', 'dark')
let queryClient: QueryClient

function stubApi() {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    const method = (init?.method ?? 'GET').toUpperCase()
    if (method === 'GET' && path === API.profile.get) {
      return Promise.resolve(Response.json(createMockProfile({
        hasProAccess: true,
        aiSummaryEnabled: false,
        language: 'en',
        timeZone: 'UTC',
        ...mocks.profile,
      }), { status: 200 }))
    }
    if (method === 'GET' && path === API.proactive.current) {
      return Promise.resolve(mocks.item ? Response.json(mocks.item, { status: 200 }) : new Response(null, { status: 204 }))
    }
    const opened = /^\/api\/ai\/proactive\/([^/]+)\/opened$/.exec(path)
    if (method === 'POST' && opened) {
      mocks.openedIds.push(opened[1]!)
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    return Promise.reject(new Error(`Unexpected request: ${method} ${path}`))
  })
}

async function flushTodayAstra(): Promise<void> {
  await TestRenderer.act(async () => {
    await vi.advanceTimersByTimeAsync(10)
  })
}

async function renderTodayAstra(extra?: React.ReactNode): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer
  const today = formatAPIDateInTimeZone(new Date(), mocks.profile.timeZone ?? 'UTC')
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(
      <QueryClientProvider client={queryClient}>
        <Shell412 tabBar={React.createElement('TabBar')}>
          <TodayAstra today={today} isTodaySelected suppressed={false} />
          {extra}
        </Shell412>
      </QueryClientProvider>,
    )
    await vi.advanceTimersByTimeAsync(10)
  })
  return tree
}

function hasText(tree: ReactTestRenderer, text: string): boolean {
  return tree.root.findAll((node) =>
    node.props.children === text,
  ).length > 0
}

describe('mobile Today Astra', () => {
  beforeEach(async () => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    mocks.item = null
    mocks.openedIds = []
    mocks.navigateProgress.mockReset()
    mocks.profile = { timeZone: 'UTC' }
    mocks.isOnline = true
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-29T12:00:00Z'))
    stubApi()
    await setToken('access-token')
    useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
    useChatStore.setState({ messages: [], proactiveEntryId: null, proactiveOutcomes: {}, isTyping: false, streamingMessageId: null })
    useUIStore.setState({ astraConversationOpen: false })
  })

  afterEach(async () => {
    queryClient.clear()
    await clearAllTokens()
    useAuthStore.setState({ user: null, sessionPhase: 'signed-out', isAuthenticated: false, isLoading: false, expiresAt: null })
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each([
    ['proactive', 'Check in', 'todayAstra.openConversation'],
    ['elapsed', 'todayAstra.returningElapsed:3', 'todayAstra.viewProgress'],
    ['bounded', 'todayAstra.returningBounded', 'todayAstra.viewProgress'],
  ])('makes the %s sentence the whole row target with a destination hint', async (variant, sentence, destination) => {
    mocks.profile.lastCompletionDate = variant === 'bounded' ? '2026-07-29' : '2026-08-26'
    if (variant === 'proactive') mocks.item = createMockProactiveItem({
      text: sentence,
    })
    const tree = await renderTodayAstra()
    const actions = tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function')
    expect(actions).toHaveLength(1)
    const action = actions[0]!
    expect(action.props.accessibilityLabel).toBe(sentence)
    expect(action.props.accessibilityHint).toBe(destination)
    expect(action.props.accessibilityRole).toBe(variant === 'proactive' ? 'button' : 'link')
    expect(StyleSheet.flatten(action.props.style)).toMatchObject({ minHeight: 48, paddingLeft: 8, paddingRight: 16, borderRadius: 12 })
    expect(action.props.hitSlop).toBeUndefined()
    const prose = action.findAll((node) => node.type === Text)[0]!
    expect(prose.props.children).toBe(sentence)
    expect(prose.props.numberOfLines).toBe(2)
    expect(prose.props.ellipsizeMode).toBe('tail')
    expect(prose.findAll((node) => typeof node.props.onPress === 'function')).toHaveLength(0)
    await TestRenderer.act(() => { (action.props.onPress as () => void)() })
    await flushTodayAstra()
    if (variant === 'proactive') {
      expect(mocks.openedIds).toEqual([mocks.item!.id])
      expect(useChatStore.getState().messages).toEqual([expect.objectContaining({ role: 'ai', content: sentence })])
      expect(useUIStore.getState().astraConversationOpen).toBe(true)
      expect(mocks.navigateProgress).not.toHaveBeenCalled()
    } else {
      expect(mocks.navigateProgress).toHaveBeenCalledWith('/progress')
      expect(mocks.openedIds).toEqual([])
      expect(useUIStore.getState().astraConversationOpen).toBe(false)
    }
  })

  it.each([
    ['three-day completion', '2026-08-26', 'todayAstra.returningElapsed:3'],
    ['four-day completion', '2026-08-25', 'todayAstra.returningElapsed:4'],
    ['window boundary', '2026-07-30', 'todayAstra.returningElapsed:30'],
    ['gap beyond the window', '2026-07-29', 'todayAstra.returningBounded'],
  ])('shows the profile interval for %s', async (_scenario, lastCompletionDate, expected) => {
    mocks.profile = { timeZone: 'UTC', lastCompletionDate }

    const tree = await renderTodayAstra()

    expect(hasText(tree, expected)).toBe(true)
  })

  it.each([null, undefined])('shows no interval for %s completion', async (lastCompletionDate) => {
    mocks.profile = { timeZone: 'UTC', lastCompletionDate }

    const tree = await renderTodayAstra()

    expect(hasText(tree, 'todayAstra.returningBounded')).toBe(false)
    expect(hasText(tree, 'todayAstra.returningElapsed:3')).toBe(false)
  })

  it('opens Progress from the returning line without marking a notification read', async () => {
    mocks.profile = { timeZone: 'UTC', lastCompletionDate: '2026-08-26' }

    const tree = await renderTodayAstra()
    const action = tree.root.findAll((node) => node.props.accessibilityRole === 'link')[0]
    if (!action) throw new Error('Returning action did not render')
    await TestRenderer.act(() => {
      ;(action.props.onPress as () => void)()
    })
    await flushTodayAstra()

    expect(mocks.navigateProgress).toHaveBeenCalledWith('/progress')
    expect(mocks.openedIds).toEqual([])
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  })

  it.each(['offline', 'quota exhausted'])('keeps Progress available when %s', async (state) => {
    mocks.profile = {
      timeZone: 'UTC', lastCompletionDate: '2026-08-26',
      aiMessagesUsed: state === 'quota exhausted' ? 10 : 0, aiMessagesLimit: 10,
    }
    mocks.isOnline = state !== 'offline'

    const tree = await renderTodayAstra()

    expect(hasText(tree, 'todayAstra.returningElapsed:3')).toBe(true)
    expect(tree.root.findAll((node) =>
      node.props.accessibilityRole === 'link' &&
      node.props.accessibilityHint === 'todayAstra.viewProgress',
    ).length).toBeGreaterThan(0)
  })

  it('renders a proactive check-in and opens its conversation', async () => {
    mocks.item = createMockProactiveItem({ text: 'Check in' })

    const tree = await renderTodayAstra()

    const action = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'Check in')[0]!
    expect(StyleSheet.flatten(action.props.style)).toMatchObject({ backgroundColor: tokens.bgWell })
    const feedback = () => action.findAll((node) => node.type === View && node.props.pointerEvents === 'none')[0]!
    expect(StyleSheet.flatten(feedback().props.style)).toMatchObject({ backgroundColor: 'transparent' })
    await TestRenderer.act(() => { (action.props.onPressIn as () => void)() })
    expect(feedback().props.accessible).toBe(false)
    expect(StyleSheet.flatten(feedback().props.style)).toMatchObject({ backgroundColor: tokens.bgHoverOpaque, borderRadius: 12, position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 })
    await TestRenderer.act(() => { (action.props.onPressOut as () => void)() })
    expect(StyleSheet.flatten(feedback().props.style)).toMatchObject({ backgroundColor: 'transparent' })
    expect(StyleSheet.flatten(action.props.style)).toMatchObject({ backgroundColor: tokens.bgWell })
    await TestRenderer.act(() => {
      ;(action.props.onPress as () => void)()
    })
    await flushTodayAstra()
    expect(mocks.openedIds).toEqual([mocks.item.id])
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
  })

  it.each(['offline', 'quota exhausted'])('keeps the fetched item available when %s', async (state) => {
    mocks.profile = { timeZone: 'UTC', aiMessagesUsed: state === 'quota exhausted' ? 10 : 0, aiMessagesLimit: 10 }
    mocks.item = createMockProactiveItem()
    mocks.isOnline = state !== 'offline'
    const tree = await renderTodayAstra()
    expect(hasText(tree, mocks.item.text)).toBe(true)
  })

  it('does not add retired inline Astra content to a 50 habit list', async () => {
    const tree = await renderTodayAstra(
      Array.from({ length: 50 }, (_, index) => React.createElement('HabitRow', { key: index })),
    )

    expect(tree.root.findAll((node) => String(node.type) === 'HabitRow')).toHaveLength(50)
    expect(hasText(tree, 'todayAstra.openConversation')).toBe(false)
  })
})
