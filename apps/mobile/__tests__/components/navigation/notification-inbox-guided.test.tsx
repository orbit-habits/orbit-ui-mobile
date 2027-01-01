import { entranceOf } from '@/__tests__/support/entrance'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StyleSheet, type ViewStyle } from 'react-native'
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { notificationKeys } from '@orbit/shared/query'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { motionPresets } from '@orbit/shared/theme'
import type { NotificationItem } from '@orbit/shared/types/notification'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { NotificationDeleteNotice } from '@/components/navigation/notification-delete-notice'
import { apiClient } from '@/lib/api-client'
import { resetPendingNotificationDeletesForTests } from '@orbit/shared/utils/pending-notification-deletes'
import { useAppToastStore } from '@/stores/app-toast-store'
import { i18n } from '@/lib/i18n'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { renderedText } from '../../support/react-test-renderer'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
type Node = import('react-test-renderer').ReactTestInstance
const translation = vi.hoisted(() => ({ t: (key: string, _values?: Record<string, unknown>) => key }))
const view = vi.hoisted(() => ({ reducedMotion: false, pathname: '/notifications', push: vi.fn(), goBack: vi.fn() }))
vi.mock('react-i18next', async () => {
  const actual = await vi.importActual<typeof import('react-i18next')>('react-i18next')
  return { ...actual, useTranslation: () => ({ t: translation.t }) }
})
vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ push: view.push, replace: vi.fn() }), usePathname: () => view.pathname }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => view.goBack }))
vi.mock('react-native-safe-area-context', async (original) => {
  const { View } = await import('react-native')
  return { ...await original<typeof import('react-native-safe-area-context')>(), SafeAreaView: View }
})
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
const offlineMocks = vi.hoisted(() => ({
  buildQueuedMutation: vi.fn((options) => ({ id: 'mutation-1', ...options })),
  createQueuedAck: vi.fn((id: string) => ({ queued: true, queuedMutationId: id })),
  isQueuedResult: vi.fn(() => false),
  queueOrExecute: vi.fn(({ execute }: { execute: () => Promise<unknown> }) => execute()),
}))
vi.mock('@/lib/offline-mutations', () => offlineMocks)
vi.mock('@/lib/haptics', () => ({ triggerHaptic: vi.fn() }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => view.reducedMotion }))

let tree: import('react-test-renderer').ReactTestRenderer | undefined
let queryClient: QueryClient
let words: typeof en = en

function serve(items: NotificationItem[], failing = false) {
  vi.mocked(apiClient).mockImplementation((url: string) => {
    if (url !== API.notifications.list) return Promise.resolve(undefined)
    return failing ? Promise.reject(new Error('offline')) : Promise.resolve({ items, unreadCount: items.filter((item) => !item.isRead).length })
  })
}
function seed(items: NotificationItem[]) {
  queryClient.setQueryData(notificationKeys.lists(), { items, unreadCount: items.filter((item) => !item.isRead).length })
  serve(items)
}
function mount() {
  void TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={queryClient}><NotificationBell /><NotificationInbox /><NotificationDeleteNotice /></QueryClientProvider>) })
}
const hosts = (predicate: (node: Node) => boolean) => tree!.root.findAll((node) => typeof node.type === 'string' && predicate(node))
const byTestId = (testID: string) => hosts((node) => node.props.testID === testID)
const isText = (node: Node) => String(node.type) === 'Text'
const texts = () => hosts(isText).map((node) => renderedText(node.props.children))
const flat = (node: Node) => StyleSheet.flatten<ViewStyle & { transition?: string }>(node.props.style as ViewStyle)
const pressables = () => hosts((node) => typeof node.props.onPress === 'function' && typeof node.props.accessibilityLabel === 'string')
const rowNames = () => pressables().map((node) => node.props.accessibilityLabel as string).filter((name) => /\. (read|unread|lido|não lido)/.test(name))
function press(label: string | RegExp) {
  const button = hosts((node) => typeof node.props.onPress === 'function' && (
    (typeof node.props.accessibilityLabel === 'string' && (typeof label === 'string' ? node.props.accessibilityLabel === label : label.test(node.props.accessibilityLabel)))
    || (typeof label === 'string' && node.findAll((child) => isText(child) && child.props.children === label).length > 0)
  ))[0]
  if (!button) throw new Error(`Missing control: ${String(label)}`)
  void TestRenderer.act(() => { (button.props.onPress as () => void)() })
}
async function advance(milliseconds: number) {
  await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) })
}
const mascots = (within?: Node) => (within ?? tree!.root).findAll((node) => typeof node.type === 'string' && node.props.testID === 'orbit-mascot')
const three = () => [
  createMockNotification({ id: 'first', title: 'First', isRead: false }),
  createMockNotification({ id: 'second', title: 'Second', isRead: false }),
  createMockNotification({ id: 'third', title: 'Third', isRead: true }),
]
const SELECTION_EXIT = `opacity ${motionPresets.selection.exitDuration}ms cubic-bezier(${motionPresets.selection.exitEasing.join(',')})`
const bellLabel = () => hosts((node) => node.props.accessibilityRole === 'image' && typeof node.props.accessibilityLabel === 'string')[0]!.props.accessibilityLabel as string

async function useLocale(locale: 'en' | 'pt-BR') {
  await i18n.changeLanguage(locale)
  translation.t = i18n.t.bind(i18n)
  words = locale === 'en' ? en : ptBR
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  view.reducedMotion = false
  view.pathname = '/notifications'
  __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
  resetPendingNotificationDeletesForTests()
  useAppToastStore.setState({ currentToast: null, queue: [] })
  await useLocale('en')
  focusManager.setFocused(true)
  await import('@/lib/query-client')
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  seed(three())
  offlineMocks.queueOrExecute.mockImplementation(({ execute }: { execute: () => Promise<unknown> }) => execute())
})

afterEach(() => {
  void TestRenderer.act(() => tree?.unmount())
  tree = undefined
  resetPendingNotificationDeletesForTests()
  useAppToastStore.setState({ currentToast: null, queue: [] })
  queryClient.clear()
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

describe('the Android Avisos inbox', () => {
  it('renders the current rows: no row motion, no settle layer and a dot only on an unread row', () => {
    mount()
    expect(rowNames()).toEqual(['First. unread', 'Second. unread', 'Third. read'])
    expect(byTestId('notification-row-motion')).toHaveLength(0)
    expect(hosts((node) => String(node.type) === 'LayoutAnimationConfig')).toHaveLength(0)
    expect(byTestId('notification-unread-surface')).toHaveLength(0)
    expect(byTestId('notification-unread-mark')).toHaveLength(0)
    expect(byTestId('notification-unread-dot')).toHaveLength(2)
  })

  it('holds the notices in a list inside the list of the page, so that only the rows near the screen exist', () => {
    seed(Array.from({ length: 50 }, (_, index) => createMockNotification({ id: `notice-${index}`, title: `Notice ${index}`, isRead: false })))
    mount()
    const rows = hosts((node) => String(node.type) === 'FlatList' && node.props.testID === 'notification-rows')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.props.data).toHaveLength(50)
    const page = hosts((node) => String(node.type) === 'FlatList' && node.props.scrollEnabled !== false)
    expect(page).toHaveLength(1)
    expect(page[0]!.findAll((node) => node === rows[0])).toHaveLength(1)
  })

  const notices = Array.from({ length: 120 }, (_, index) => createMockNotification({ id: `notice-${index}`, title: `Notice ${index}`, isRead: false }))
  const servePages = () => vi.mocked(apiClient).mockImplementation((url: string) => {
    const [path, query] = url.split('?')
    if (path !== API.notifications.list) return Promise.resolve(undefined)
    const offset = Number(new URLSearchParams(query).get('offset') ?? 0)
    return Promise.resolve({ items: notices.slice(offset, offset + 50), unreadCount: 120, totalCount: 120 })
  })
  const rowList = () => hosts((node) => String(node.type) === 'FlatList' && node.props.testID === 'notification-rows')[0]!
  const nearEnd = async () => { await TestRenderer.act(async () => { (rowList().props.onEndReached as (() => void) | undefined)?.(); await vi.advanceTimersByTimeAsync(1) }) }
  const seedFirstPage = () => { queryClient.setQueryData(notificationKeys.lists(), { items: notices.slice(0, 50), unreadCount: 120, totalCount: 120 }); servePages() }
  const listReads = () => vi.mocked(apiClient).mock.calls.map(([url]) => url).filter((url) => url.startsWith(API.notifications.list) && url.includes('?'))

  it('reads the next page each time a person nears the end, until the last notice', async () => {
    seedFirstPage()
    mount()
    await nearEnd()
    expect(rowList().props.data).toHaveLength(100)
    await nearEnd()
    expect(rowList().props.data).toHaveLength(120)
    expect(rowList().props.onEndReached).toBeUndefined()
    expect(listReads()).toEqual([`${API.notifications.list}?offset=50&limit=50`, `${API.notifications.list}?offset=100&limit=50`])
  })

  it('stops when the API answers with the first page again', async () => {
    seedFirstPage()
    vi.mocked(apiClient).mockImplementation(() => Promise.resolve({ items: notices.slice(0, 50), unreadCount: 120, totalCount: 120 }))
    mount()
    await nearEnd()
    expect(rowList().props.data).toHaveLength(50)
    expect(rowList().props.onEndReached).toBeUndefined()
  })

  it('shows that the retry of a failed first read is at work until the read ends', async () => {
    queryClient.removeQueries({ queryKey: notificationKeys.lists() })
    serve([], true)
    mount()
    await advance(0)
    const stateOf = (node: Node) => node.props.accessibilityState as { busy?: boolean } | undefined
    const retries = (node: Node) => node.findAll((child) => isText(child) && child.props.children === words.common.retry).length > 0
    const busy = () => stateOf(hosts((node) => stateOf(node)?.busy !== undefined && retries(node))[0]!)?.busy
    expect(busy()).toBe(false)
    vi.mocked(apiClient).mockReturnValue(new Promise(() => {}))
    press(words.common.retry)
    await advance(0)
    expect(busy()).toBe(true)
  })

  it('keeps the notices when the next page fails, and reads it again on a retry', async () => {
    seedFirstPage()
    vi.mocked(apiClient).mockImplementationOnce(() => Promise.reject(new Error('offline')))
    mount()
    await nearEnd()
    expect(rowList().props.data).toHaveLength(50)
    expect(texts()).toContain(words.notifications.loadMoreError)
    press(words.common.retry)
    await advance(1)
    expect(rowList().props.data).toHaveLength(100)
    expect(texts()).not.toContain(words.notifications.loadMoreError)
  })

  it('marks an older notice as read on its page and in the count of the title', async () => {
    seedFirstPage()
    mount()
    await nearEnd()
    vi.mocked(apiClient).mockImplementation(() => new Promise(() => {}))
    press(/^Notice 70\./)
    await advance(1)
    expect(queryClient.getQueryData(notificationKeys.lists())).toMatchObject({ unreadCount: 119 })
    expect((rowList().props.data as NotificationItem[])[70]!.isRead).toBe(true)
  })

  it('opens a new notice with view and delete', async () => {
    seed([createMockNotification({ id: 'habit', title: 'Walk', isRead: false, url: '/habits/abc', habitId: 'abc' })])
    mount()
    vi.mocked(apiClient).mockImplementation(() => new Promise(() => {}))
    press(/^Walk\./)
    press(/^Walk\./)
    await advance(1)
    expect(vi.mocked(apiClient).mock.calls.filter(([url]) => url === API.notifications.markRead('habit'))).toHaveLength(1)
    expect(texts().filter((value) => value === en.notifications.markAsRead)).toHaveLength(0)
    expect(texts().filter((value) => value === en.notifications.delete)).toHaveLength(1)
    expect(texts().filter((value) => value === en.notifications.openIn)).toHaveLength(1)
  })

  it('brings a new notification with no entrance and keeps every mounted row, and a delete that commits keeps them too', async () => {
    mount()
    const rowsBefore = byTestId('notification-rows')[0]
    const motionRow = (title: string) => byTestId('notification-row-motion').find((row) => row.findAll((node) => node.props.accessibilityLabel === `${title}. unread`).length > 0)!
    const firstBefore = motionRow('First')
    seed([createMockNotification({ id: 'new', title: 'New', isRead: false }), ...three()])
    await advance(0)
    expect(rowNames()).toEqual(['New. unread', 'First. unread', 'Second. unread', 'Third. read'])
    expect(byTestId('notification-rows')[0]).toBe(rowsBefore)
    expect(motionRow('First')).toBe(firstBefore)
    expect(entranceOf(motionRow('New'))).toBeUndefined()

    serve([createMockNotification({ id: 'new', title: 'New', isRead: false }), ...three().filter((item) => item.id !== 'second')])
    press('Delete: Second')
    await advance(6000)
    expect(vi.mocked(apiClient).mock.calls.filter(([url]) => url === API.notifications.delete('second'))).toHaveLength(1)
    await advance(0)
    expect(rowNames()).toEqual(['New. unread', 'First. unread', 'Third. read'])
    expect(byTestId('notification-rows')[0]).toBe(rowsBefore)
    expect(motionRow('First')).toBe(firstBefore)
  })

  it('shows the current message with retry when a delete fails', async () => {
    vi.mocked(apiClient).mockImplementation((url: string) => {
      if (url === API.notifications.delete('second')) return Promise.reject(new Error('Server error'))
      return Promise.resolve({ items: three(), unreadCount: 2 })
    })
    mount()
    press('Delete: Second')
    await advance(5000)
    await TestRenderer.act(async () => { await Promise.resolve(); await Promise.resolve() })
    await advance(1)
    await advance(1)
    expect(texts()).toContain(en.notifications.deleteError)
    expect(rowNames()).toEqual(['First. unread', 'Second. unread', 'Third. read'])
    press(en.common.retry)
    await advance(5000)
    expect(vi.mocked(apiClient).mock.calls.filter(([url]) => url === API.notifications.delete('second'))).toHaveLength(2)
  })

  it.each(['/social', '/public-profile/ana', '/u/ana'])('renders no notification that targets %s', (url) => {
    seed([createMockNotification({ id: 'retired', title: 'Retired', isRead: false, url }), createMockNotification({ id: 'kept', title: 'Kept', isRead: false })])
    mount()
    expect(rowNames()).toEqual(['Kept. unread'])
    expect(texts()).not.toContain('Retired')
    expect(bellLabel()).toBe('Alerts, 1 unread')
  })

  it('never rolls the first count that the inbox loads on a cold start', async () => {
    queryClient.removeQueries({ queryKey: notificationKeys.lists() })
    serve(three())
    void TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={queryClient}><NotificationBell /></QueryClientProvider>) })
    expect(bellLabel()).toBe('Alerts')
    await advance(0)
    expect(bellLabel()).toBe('Alerts, 2 unread')
    expect(byTestId('notification-count-roll')).toHaveLength(0)
  })

})
