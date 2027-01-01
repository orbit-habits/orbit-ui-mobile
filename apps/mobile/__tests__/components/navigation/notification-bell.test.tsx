import { SIZES } from '@/components/kit/sizes'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { Resvg } from '@resvg/resvg-js'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { createMockNotification, createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import type { NotificationItem } from '@orbit/shared/types/notification'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import * as Menu from '@/components/ui/dropdown-menu'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { Bell, Sun } from '@/components/ui/icons'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { NotificationDeleteNotice } from '@/components/navigation/notification-delete-notice'
import { NotificationDetailModal } from '@/components/navigation/notification-detail-modal'
import { resetPendingNotificationDeletesForTests } from '@orbit/shared/utils/pending-notification-deletes'
import { createTokensV2 } from '@/lib/theme'
import { useUIStore } from '@/stores/ui-store'
import { useChatStore } from '@/stores/chat-store'
import { useHabitCreateNavigationGuard } from '@/hooks/use-habit-create-navigation-guard'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import { apiClient } from '@/lib/api-client'
import { measureInteractionFills } from '@/__tests__/support/interaction-fill-geometry'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'
import { pressableStyle } from '@/__tests__/support/press-feedback'

const TestRenderer = require('react-test-renderer')
const testI18n = createInstance()
const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
void testI18n.use(ICU).init({
  resources: { en: { translation: en }, 'pt-BR': { translation: pt } },
  lng: 'en', fallbackLng: 'en', initAsync: false,
})
const state = vi.hoisted(() => ({
  notifications: [] as NotificationItem[], unreadCount: 0, isLoading: false, isError: false,
  locale: 'en', mode: 'dark', pathname: '/', push: vi.fn(), replace: vi.fn(), back: vi.fn(), refetch: vi.fn(), mark: vi.fn(), markAll: vi.fn(),
  remove: vi.fn(), clear: vi.fn(),
}))
vi.mock('react-native', async (original) => {
  const native = await original<typeof import('react-native')>()
  const { renderedFlatList } = await import('@/__tests__/support/rendered-flat-list')
  return { ...native, FlatList: renderedFlatList(native.View) }
})
vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ push: state.push, replace: state.replace }), usePathname: () => state.pathname }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => state.back }))
vi.mock('react-native-safe-area-context', async (original) => {
  const { View } = await import('react-native')
  return { ...await original<typeof import('react-native-safe-area-context')>(), SafeAreaView: View }
})
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: state.mode }),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => testI18n.getFixedT(state.locale)(key, values),
  }),
}))
vi.mock('@/hooks/use-notifications', () => ({
  useNotifications: () => ({ ...state }),
  useOlderNotifications: () => ({ items: state.notifications, hasMore: false, loadMore: vi.fn(), isLoadingMore: false, loadMoreFailed: false }),
  useMarkNotificationRead: () => ({ mutate: state.mark }),
  useMarkAllNotificationsRead: () => ({ mutate: state.markAll }),
  useDeleteNotification: () => ({ mutate: state.remove, mutateAsync: (id: string) => Promise.resolve(state.remove(id)) }),
  useDeleteAllNotifications: () => ({ mutate: state.clear }),
}))
vi.mock('@/lib/haptics', () => ({ triggerHaptic: vi.fn() }))
vi.mock('@/lib/api-client', () => ({
  apiClient: vi.fn((path: string) => {
    const url = new URL(path, 'https://example.test')
    const context = url.searchParams.get('clientContext')
    return Promise.resolve(url.pathname === API.proactive.current && context !== null && JSON.parse(context).platform === 'mobile'
      ? createMockProactiveItem() : undefined)
  }),
}))

type Node = {
  type: unknown
  props: { onClose?: () => void; title?: string; accessibilityLabel?: string; accessibilityRole?: string; accessible?: boolean; testID?: string; children?: unknown; style?: unknown; size?: number; color?: string; onPressIn?: () => void; onPressOut?: () => void; onFocus?: () => void; onBlur?: () => void; onHoverIn?: () => void; onHoverOut?: () => void; onPress?: () => void; accessibilityState?: { busy?: boolean } }
  parent: Node | null
  findAll: (predicate: (node: Node) => boolean) => Node[]
}
type Tree = { root: Node; update: (element: React.ReactNode) => void; unmount: () => void; toJSON: () => Parameters<typeof measureInteractionFills>[0] }
let trees: Tree[] = []
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
function render(element: React.ReactNode = <><NotificationInbox /><NotificationDeleteNotice /></>): Tree {
  let tree: Tree
  TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>) })
  trees.push(tree!)
  return tree!
}
function hosts(tree: Tree, type: string, label?: string) {
  return tree.root.findAll((node) => node.type === type && (label === undefined || node.props.accessibilityLabel === label))
}
function deleteFromSheet(tree: Tree, title: string, target = 'Progress') {
  const messages = state.locale === 'en' ? en : pt
  press(tree, `${title}. ${messages.notifications.unread}. ${state.locale === 'en' ? target : messages.nav.progress}`)
  press(tree, state.locale === 'en' ? en.notifications.delete : pt.notifications.delete)
}
function press(tree: Tree, label: string) {
  const messages = state.locale === 'en' ? en : pt
  if ([messages.notifications.markAllReadMenu, messages.notifications.deleteAll].includes(label) && hosts(tree, 'Pressable', label).length === 0 && text(tree, label).length === 0) {
    press(tree, messages.notifications.options)
  }
  const button = hosts(tree, 'Pressable', label)[0] ?? hosts(tree, 'Pressable').find(
    (node) => node.props.accessibilityLabel === label || node.findAll((child) => child.type === 'Text' && child.props.children === label).length > 0,
  )
  expect(button, label).toBeDefined()
  TestRenderer.act(() => button!.props.onPress?.())
}
function text(tree: Tree, value: string) {
  return hosts(tree, 'Text').filter((node) => node.props.children === value)
}
function words(node: Node) {
  return React.Children.toArray(node.props.children as React.ReactNode).filter((child): child is string | number => typeof child === 'string' || typeof child === 'number').join('').replaceAll('\u00a0', ' ')
}
function heading(tree: Tree, value: string) {
  return hosts(tree, 'View').filter((node) => node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === value)
}
function noteText(tree: Tree, part: string) {
  return hosts(tree, 'Text').filter((node) => words(node).includes(part))
}
function testId(tree: Tree, id: string) {
  return tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === id)
}
function refresh(tree: Tree) {
  TestRenderer.act(() => tree.update(<QueryClientProvider client={queryClient}><NotificationInbox /><NotificationDeleteNotice /></QueryClientProvider>))
}
function seed(count: number) {
  state.notifications = Array.from({ length: count }, (_, index) => createMockNotification({
    id: String(index), title: `Alert ${index}`, url: '/progress', isRead: false,
  }))
  state.unreadCount = count
}
beforeEach(() => {
  useUIStore.setState({ aiConversationOpen: false })
  useChatStore.setState({ messages: [], proactiveOutcomes: {} })
  vi.useFakeTimers()
  vi.clearAllMocks()
  resetPendingNotificationDeletesForTests()
  Object.assign(state, { notifications: [], unreadCount: 0, isLoading: false, isError: false, locale: 'en', mode: 'dark', pathname: '/' })
  state.mark.mockImplementation((id: string) => {
    state.notifications = state.notifications.map((item) => item.id === id ? { ...item, isRead: true } : item)
    state.unreadCount -= 1
  })
  state.markAll.mockImplementation(() => {
    state.notifications = state.notifications.map((item) => ({ ...item, isRead: true }))
    state.unreadCount = 0
  })
  state.remove.mockImplementation((id: string) => {
    state.notifications = state.notifications.filter((item) => item.id !== id)
    state.unreadCount -= 1
  })
  state.clear.mockImplementation(() => { state.notifications = []; state.unreadCount = 0 })
})
afterEach(() => {
  sheetTestControls.defer(false)
  TestRenderer.act(() => trees.forEach((tree) => tree.unmount()))
  trees = []
  __resetTestHostConfig()
  queryClient.clear()
  resetPendingNotificationDeletesForTests()
  vi.useRealTimers()
})

describe('mobile alerts', () => {
  it.each(['/social?tab=buddies', '/public-profile/123', '/u/example'])(
    'hides retired %s from the inbox and badge while preserving active rows', (url) => {
      state.notifications = [
        createMockNotification({ id: 'streak', title: 'Streak saved', url: '/streak' }),
        createMockNotification({ id: 'retired', title: 'Retired notification', url }),
        createMockNotification({ id: 'celebration', title: 'Achievement earned', isRead: true }),
        createMockNotification({ id: 'unknown', title: 'Unknown destination', url: '/unknown' }),
      ]
      state.unreadCount = 3
      const tree = render(<><NotificationBell /><NotificationInbox /></>)
      expect(hosts(tree, 'Pressable', 'Alerts, 2 unread')).toHaveLength(1)
      expect(text(tree, 'Retired notification')).toHaveLength(0)
      for (const title of ['Streak saved', 'Achievement earned', 'Unknown destination']) {
        expect(hosts(tree, 'Pressable').filter((node) => node.props.accessibilityLabel?.startsWith(`${title}.`))).toHaveLength(1)
      }
      press(tree, en.notifications.markAllReadMenu)
      expect(state.markAll).toHaveBeenCalledOnce()
    },
  )

  it('shows the empty inbox and no unread badge when every row is retired', () => {
    state.notifications = ['/social?tab=buddies', '/public-profile/123', '/u/example'].map(
      (url, index) => createMockNotification({ id: `retired-${index}`, url }),
    )
    state.unreadCount = 3
    const tree = render(<><NotificationBell /><NotificationInbox /></>)
    expect(hosts(tree, 'Pressable', 'Alerts')).toHaveLength(1)
    expect(testId(tree, 'notification-dot')).toHaveLength(0)
    expect(heading(tree, en.notifications.empty)).toHaveLength(1)
    expect(hosts(tree, 'Pressable', en.notifications.options)).toHaveLength(0)
  })

  it.each(['dark', 'light'] as const)('draws the bell as a 44 target with one dot, and the count in its label, in %s', (mode) => {
    state.mode = mode
    state.unreadCount = 25
    const tree = render(<NotificationBell />)
    const button = hosts(tree, 'Pressable', 'Alerts, 25 unread')[0]!
    expect(pressableStyle(button, false)).toMatchObject({ minWidth: 44, minHeight: 44 })
    expect(testId(tree, 'notification-dot')).toHaveLength(1)
    state.unreadCount = 0
    TestRenderer.act(() => tree.update(<QueryClientProvider client={queryClient}><NotificationBell /></QueryClientProvider>))
    expect(testId(tree, 'notification-dot')).toHaveLength(0)
  })
  it.each(['dark', 'light'] as const)('keeps the words of a row and of its detail readable in %s', (mode) => {
    state.mode = mode
    vi.setSystemTime(new Date('2026-09-06T12:00:00Z'))
    state.notifications = [createMockNotification({ title: 'Reminder', body: 'Time for a walk',
      url: '/calendar', isRead: false, createdAtUtc: '2026-09-06T11:55:00Z' })]
    const tree = render()
    const colorOf = (node: Node) => (StyleSheet.flatten(node.props.style) as { color: string }).color
    const note = noteText(tree, 'Time for a walk\n5 min ago · Calendar')[0]!
    const tokens = createTokensV2('purple', mode)
    expect(contrastOnSurface(colorOf(note), [tokens.bg])).toBeGreaterThanOrEqual(4.5)
    press(tree, 'Reminder. unread. Calendar')
    const sheet = createTokensV2('purple', mode === 'dark' ? 'light' : 'dark')
    for (const part of ['Time for a walk', '5 min ago · Calendar']) {
      const matches = hosts(tree, 'Text').filter((node) => words(node) === part)
      expect(colorOf(matches.at(-1)!), part).toBe(sheet.fg2)
      expect(contrastOnSurface(sheet.fg2, [sheet.bgSheet])).toBeGreaterThanOrEqual(4.5)
    }
  })
  it.each([
    ['/', null, en.nav.today], ['/calendar-sync', null, en.nav.calendar], ['/streak', null, en.nav.progress],
    ['/profile', null, en.nav.profile], ['/', 'a12b34cd-1234-4567-89ab-123456789abc', en.notifications.habit],
  ] as const)('names the destination %s with habit %s in the note of the row', (url, habitId, target) => {
    state.notifications = [createMockNotification({ title: 'Reminder', body: 'Body', url, habitId, isRead: false })]
    const tree = render()
    const row = hosts(tree, 'Pressable').find((node) => node.props.accessibilityLabel?.startsWith('Reminder. unread.'))!
    expect(row.props.accessibilityLabel).toBe(`Reminder. unread. ${target}`)
    expect(row.findAll((node) => node.type === 'Text').some((node) => words(node).endsWith(` · ${target}`))).toBe(true)
  })
  it('uses canonical ghost list and read actions and a destructive detail delete', () => {
    seed(1)
    const tree = render()
    const action = (label: string) => hosts(tree, 'Pressable').find(
      (node) => node.props.accessibilityLabel === label || node.findAll((child) => child.type === 'Text' && child.props.children === label).length > 0,
    )!
    press(tree, en.notifications.options)
    for (const label of [en.notifications.markAllReadMenu, en.notifications.deleteAll]) {
      expect(action(label).props.accessibilityRole).toBe('menuitem')
    }
    press(tree, 'attempt-dismiss')
    press(tree, 'Alert 0. unread. Progress')
    expect(action(en.notifications.markAsRead)).toBeUndefined()
    expect(action('Delete').props.testID).toBe('button-destructive-sm')
  })

  it('keeps detail actions in the pinned sheet slot when a long body scrolls', () => {
    const longBody = Array.from({ length: 80 }, (_, index) => `Line ${index + 1}`).join('\n')
    const tree = render(<NotificationDetailModal
      open
      notification={createMockNotification({ body: longBody, url: '/progress', isRead: false })}
      onClose={vi.fn()}
      onMarkAsRead={vi.fn()}
      onDelete={vi.fn()}
    />)
    const body = testId(tree, 'sheet-body-slot')[0]!
    const actions = testId(tree, 'sheet-actions-slot')[0]!

    expect(body.findAll((node) => node.type === 'Text' && node.props.children === longBody)).toHaveLength(1)
    expect(body.findAll((node) => node.type === 'Pressable')).toHaveLength(0)
    for (const label of ['Open', en.notifications.markAsRead, en.notifications.delete]) {
      expect(actions.findAll((node) => node.type === 'Pressable' && (node.props.accessibilityLabel === label || node.findAll((child) => child.type === 'Text' && child.props.children === label).length > 0))).toHaveLength(1)
    }
  })

  it('keeps rejected destinations out of the detail actions', () => {
    const tree = render(<NotificationDetailModal
      open
      notification={createMockNotification({ url: '//evil.com', isRead: false })}
      onClose={vi.fn()}
      onMarkAsRead={vi.fn()}
      onDelete={vi.fn()}
    />)
    const actionLabels = testId(tree, 'sheet-actions-slot')[0]!.findAll((node) => node.type === 'Pressable')
      .map((node) => node.props.accessibilityLabel ?? node.findAll((child) => child.type === 'Text')[0]?.props.children)

    expect(actionLabels).toEqual([en.notifications.delete, en.notifications.markAsRead])
  })

  it.each([
    ['en', en.notifications.markAllReadMenu, 'Mark read'],
    ['pt-BR', pt.notifications.markAllReadMenu, 'Marcar lido'],
  ] as const)('keeps bulk and single read actions distinct in %s', (locale, bulkLabel, singleLabel) => {
    state.locale = locale
    seed(1)
    const tree = render()
    const messages = locale === 'en' ? en : pt

    press(tree, messages.notifications.options)
    expect(tree.root.findAll((node) => node.type === Menu.Content)[0]!.props.title).toBe(messages.notifications.title)
    expect(text(tree, bulkLabel)).toHaveLength(1)
    press(tree, 'attempt-dismiss')
    press(tree, `Alert 0. ${messages.notifications.unread}. ${messages.nav.progress}`)
    const singleActions = hosts(tree, 'Pressable').filter((node) =>
      node.findAll(
        (child) => child.type === 'Text' && child.props.children === singleLabel,
      ).length > 0,
    )
    expect(singleActions).toHaveLength(0)
    expect(state.mark).toHaveBeenCalledExactlyOnceWith('0')
    expect(bulkLabel).not.toBe(singleLabel)
  })

  it('identifies the queued delete with a neutral trash glyph beside undo', () => {
    seed(1)
    const tree = render()
    deleteFromSheet(tree, 'Alert 0')
    const notice = testId(tree, 'toast-neutral')[0]!
    const icons = notice.findAll((node) => node.type === 'Trash2')
    expect(icons).toHaveLength(1)
    expect(icons[0]!.props).toMatchObject({ size: 20, color: createTokensV2('purple', 'dark').fg2 })
    expect(hosts(tree, 'Pressable', 'Undo')).toHaveLength(1)
  })
  it.each(['en', 'pt-BR'])('omits the on-page inbox bell in %s', (locale) => {
    state.locale = locale
    state.pathname = '/notifications'
    seed(2)
    const tree = render()
    expect(testId(tree, 'notification-dot')).toHaveLength(0)
    press(tree, locale === 'en' ? en.notifications.options : pt.notifications.options)
    expect(text(tree, locale === 'en' ? en.notifications.markAllReadMenu : pt.notifications.markAllReadMenu)).toHaveLength(1)
  })
  it('renders the standalone bell passively on the current inbox route', () => {
    state.pathname = '/notifications'
    const tree = render(<NotificationBell />)
    expect(hosts(tree, 'Pressable', 'Alerts')).toHaveLength(0)
    expect(hosts(tree, 'View', 'Alerts')[0]!.props.accessibilityRole).toBe('image')
  })
  it('draws the bell with a stroke from the set and the stroke of the theme icon beside it', () => {
    const tree = render(<><NotificationBell /><ThemeToggle /></>)
    const strokeOf = (type: unknown) => (tree.root.findAll((node) => node.type === type)[0]!.props as { strokeWidth?: number }).strokeWidth
    const bell = strokeOf(Bell)
    expect([1.5, 2, 2.5]).toContain(bell)
    expect(bell).toBe(strokeOf(Sun))
  })
  it('pushes the inbox and keeps zero absent', () => {
    const tree = render(<NotificationBell />)
    press(tree, 'Alerts')
    expect(state.push).toHaveBeenCalledWith('/notifications')
    expect(testId(tree, 'notification-dot')).toHaveLength(0)
  })
  it('closes Orbit before the header bell opens the inbox', () => {
    useUIStore.getState().setAiConversationOpen(true)
    const tree = render(<NotificationBell />)
    press(tree, 'Alerts')
    expect(useUIStore.getState().aiConversationOpen).toBe(false)
    expect(state.push).toHaveBeenCalledWith('/notifications')
  })
  it.each([false, true])('preserves Orbit until guarded bell navigation is confirmed with discard=%s', (discard) => {
    const onNavigate = vi.fn<(action: () => void) => void>()
    function GuardedBell() {
      useHabitCreateNavigationGuard({ active: true, leaving: false, onNavigate })
      return <NotificationBell />
    }
    useUIStore.getState().setAiConversationOpen(true)
    const tree = render(<GuardedBell />)
    press(tree, 'Alerts')
    expect(onNavigate).toHaveBeenCalledOnce()
    expect(useUIStore.getState().aiConversationOpen).toBe(true)
    expect(state.push).not.toHaveBeenCalled()
    expect(state.replace).not.toHaveBeenCalled()
    if (discard) {
      TestRenderer.act(() => onNavigate.mock.calls[0]![0]())
      expect(useUIStore.getState().aiConversationOpen).toBe(false)
      expect(state.replace).toHaveBeenCalledExactlyOnceWith('/notifications')
    }
  })
  it('renders an empty inbox without an action and a visible back affordance', () => {
    const tree = render()
    expect(heading(tree, 'Nothing to see here')).toHaveLength(1)
    expect(hosts(tree, 'Pressable', 'Delete all')).toHaveLength(0)
    expect(hosts(tree, 'Pressable', en.notifications.markAllReadMenu)).toHaveLength(0)
    press(tree, en.common.backToToday)
    expect(state.back).toHaveBeenCalledWith('/')
  })
  it('draws one list skeleton while the inbox loads, with no empty sentence', () => {
    state.isLoading = true
    const tree = render()
    expect(tree.root.findAll((node) => node.type === PageSkeleton)).toHaveLength(1)
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'progressbar' && node.props.accessibilityLabel === en.common.loading)).not.toHaveLength(0)
    expect(heading(tree, 'Nothing to see here')).toHaveLength(0)
  })
  it('offers retry on a load failure', () => {
    state.isError = true
    const tree = render()
    expect(heading(tree, en.notifications.loadError)).toHaveLength(1)
    expect(tree.root.findAll((node: { type: unknown; props: { children?: unknown } }) => node.type === 'Text' && node.props.children === en.notifications.loadErrorNext)).toHaveLength(1)
    press(tree, en.common.retry)
    expect(state.refetch).toHaveBeenCalledOnce()
  })
  it.each([1, 50])('renders all %s returned items', (count) => {
    seed(count)
    expect(testId(render(), 'notification-unread')).toHaveLength(count)
  })
  it('marks on open and distinguishes unread without colour', () => {
    seed(1)
    const tree = render()
    expect(testId(tree, 'notification-unread-dot')).toHaveLength(1)
    expect(StyleSheet.flatten(testId(tree, 'notification-title').find((node) => node.type === 'Text')!.props.style)).toMatchObject({ fontFamily: 'Geist_500Medium' })
    press(tree, 'Alert 0. unread. Progress')
    expect(state.mark).toHaveBeenCalledExactlyOnceWith('0')
    refresh(tree)
    expect(testId(tree, 'notification-unread-dot')).toHaveLength(0)
    expect(StyleSheet.flatten(testId(tree, 'notification-title').find((node) => node.type === 'Text')!.props.style)).toMatchObject({ fontFamily: 'Geist_400Regular' })
    expect(hosts(tree, 'Pressable', en.notifications.markAsRead)).toHaveLength(0)
    press(tree, 'attempt-dismiss')
    press(tree, 'Alert 0. read. Progress')
    expect(state.mark).toHaveBeenCalledTimes(1)
  })
  it.each(['en', 'pt-BR'])('announces the title, read state and habit destination in %s', (locale) => {
    state.locale = locale
    const messages = locale === 'en' ? en : pt
    state.notifications = [createMockNotification({ title: 'Reminder', url: '/', habitId: 'a12b34cd-1234-4567-89ab-123456789abc', isRead: false })]
    state.unreadCount = 1
    const tree = render()
    expect(hosts(tree, 'Pressable', `Reminder. ${messages.notifications.unread}. ${messages.notifications.habit}`)).toHaveLength(1)
    state.notifications[0] = { ...state.notifications[0]!, isRead: true }
    refresh(tree)
    expect(hosts(tree, 'Pressable', `Reminder. ${messages.notifications.read}. ${messages.notifications.habit}`)).toHaveLength(1)
  })

  it('marks all read and removes only the mark action', () => {
    seed(2)
    const tree = render()
    press(tree, en.notifications.markAllReadMenu)
    refresh(tree)
    expect(hosts(tree, 'Pressable', en.notifications.markAllReadMenu)).toHaveLength(0)
    expect(testId(tree, 'notification-read')).toHaveLength(2)
    press(tree, en.notifications.options)
    expect(text(tree, 'Delete all')).toHaveLength(1)
  })
  it.each(['en', 'pt-BR'])('deletes through the sibling row action with Undo in %s', (locale) => {
    state.locale = locale
    const messages = locale === 'en' ? en : pt
    const deleteLabel = `${locale === 'en' ? 'Delete' : 'Apagar'}: Alert 0`
    const bodyLabel = `Alert 0. ${messages.notifications.unread}. ${messages.nav.progress}`
    const siblingLabel = `Alert 1. ${messages.notifications.unread}. ${messages.nav.progress}`
    seed(2)
    const tree = render()
    expect(hosts(tree, 'Pressable', deleteLabel)).toHaveLength(1)
    const body = hosts(tree, 'Pressable', bodyLabel)[0]!
    expect(body.findAll((node) => node.props.accessibilityLabel === deleteLabel)).toHaveLength(0)
    const remove = hosts(tree, 'Pressable', deleteLabel)[0]!
    const rowOf = (node: Node) => { let owner = node.parent; while (owner && owner.props.testID !== 'notification-unread') owner = owner.parent; return owner }
    expect(rowOf(remove)).toBeDefined()
    expect(rowOf(remove)).toBe(rowOf(body))
    const style = remove.props.style
    expect(StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style))
      .toMatchObject({ width: 44, height: 44, flexShrink: 0 })
    press(tree, deleteLabel)
    expect(text(tree, messages.notifications.markAsRead)).toHaveLength(0)
    expect(hosts(tree, 'Pressable', siblingLabel)).toHaveLength(1)
    expect(hosts(tree, 'Pressable', bodyLabel)).toHaveLength(0)
    expect(state.remove).not.toHaveBeenCalled()
    TestRenderer.act(() => vi.advanceTimersByTime(4000))
    press(tree, messages.notifications.deleteUndo)
    expect(hosts(tree, 'Pressable', bodyLabel)).toHaveLength(1)
    expect(hosts(tree, 'Pressable', messages.notifications.deleteUndo)).toHaveLength(0)
    TestRenderer.act(() => vi.advanceTimersByTime(5000))
    expect(state.remove).not.toHaveBeenCalled()
    press(tree, deleteLabel)
    TestRenderer.act(() => vi.advanceTimersByTime(5000))
    expect(hosts(tree, 'Pressable', messages.notifications.deleteUndo)).toHaveLength(0)
    expect(hosts(tree, 'Pressable', bodyLabel)).toHaveLength(0)
    expect(state.remove).toHaveBeenCalledOnce()
  })
  it.each([
    ['en', 'All 50 alerts leave the list. There is no way to undo this.'],
    ['pt-BR', 'Os 50 avisos saem da lista. Não há como desfazer.'],
  ])('confirms the full scope and irreversible clear in %s', (locale, confirmBody) => {
    state.locale = locale
    seed(50)
    const messages = locale === 'en' ? en : pt
    const tree = render()
    press(tree, messages.notifications.deleteAll)
    expect(text(tree, confirmBody)).toHaveLength(1)
    const confirmation = tree.root.findAll((node) => node.type === ConfirmSheet)[0]!
    const title = confirmation.props.title!
    const glyphs = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="100"><text x="0" y="44" font-family="Geist" font-size="44">${title}</text></svg>`, {
      font: { fontFiles: [require.resolve('@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf')], loadSystemFonts: false },
    }).getBBox()
    expect(glyphs).not.toBeNull()
    expect(glyphs!.width).toBeLessThanOrEqual(320 - 2 * 24 - 16 - 48)
    for (const action of confirmation.findAll((node) => node.type === 'Pressable' && node.props.testID?.startsWith('button-') === true)) {
      const style = action.props.style
      const bounds = StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style)
      expect(bounds.height ?? bounds.minHeight).toBeGreaterThanOrEqual(48)
    }
    expect(state.clear).not.toHaveBeenCalled()
    press(tree, messages.common.cancel)
    expect(testId(tree, 'notification-unread')).toHaveLength(50)
    deleteFromSheet(tree, 'Alert 0')
    press(tree, messages.notifications.deleteAll)
    press(tree, messages.notifications.deleteAllAction)
    refresh(tree)
    expect(heading(tree, messages.notifications.empty)).toHaveLength(1)
    expect(hosts(tree, 'Pressable', messages.notifications.deleteUndo)).toHaveLength(0)
    TestRenderer.act(() => vi.advanceTimersByTime(5000))
    expect(state.remove).not.toHaveBeenCalled()
  })
  it.each([
    ['en', 'The alert leaves the list. There is no way to undo this.'],
    ['pt-BR', 'O aviso sai da lista. Não há como desfazer.'],
  ])('names the one visible alert in the clear confirmation in %s', (locale, confirmBody) => {
    state.locale = locale
    seed(1)
    const messages = locale === 'en' ? en : pt
    const tree = render()
    press(tree, messages.notifications.deleteAll)
    expect(text(tree, confirmBody)).toHaveLength(1)
  })

  it('groups the small intrinsic detail actions from the leading edge, the main one first and the quiet ones after it', () => {
    const tree = render(<NotificationDetailModal open
      notification={createMockNotification({ url: '/progress', isRead: false })}
      onClose={vi.fn()} onMarkAsRead={vi.fn()} onDelete={vi.fn()} />)
    const slot = testId(tree, 'sheet-actions-slot')[0]!
    const row = slot.findAll((node) => node.type === 'View' && node.props.testID === 'action-row')[0]
    expect(row).toBeDefined()
    expect(StyleSheet.flatten(row!.props.style as StyleProp<ViewStyle>)).toMatchObject({
      flexDirection: 'row', flexWrap: 'wrap', columnGap: SIZES.ways.column,
    })
    expect(slot.findAll((node) => node.type === 'Pressable')
      .map((node) => node.props.accessibilityLabel ?? node.findAll((child) => child.type === 'Text')[0]?.props.children))
      .toEqual(['Open', en.notifications.delete, en.notifications.markAsRead])
    expect(slot.findAll((node) => node.type === 'View' && StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>).flex === 1)).toHaveLength(0)
  })

  it.each([
    ['goal deadline in English', 'Read 10 books', "Your goal is due tomorrow - you're at 3/10 books"],
    ['goal deadline in Portuguese', 'Ler 10 livros', 'Sua meta termina amanhã. Progresso: 3/10 livros'],
    ['streak freeze in English', 'Streak protected', 'We used a freeze to keep your 7-day streak alive after a day with no check-ins.'],
    ['streak freeze in Portuguese', 'Sequência protegida', 'Usamos um congelamento para manter sua sequência de 7 dias depois de um dia sem registro.'],
    ['achievement', 'New achievement: First Orbit', 'Create your first habit (+25 XP)'],
    ['level up', 'You reached level 3', 'Keep the streak going.'],
  ])('leads the %s row to Progress and opens it from the sheet', (_kind, title, body) => {
    state.notifications = [createMockNotification({ title, body, url: '/progress', habitId: null, isRead: false })]
    state.unreadCount = 1
    const tree = render()
    const rows = hosts(tree, 'Pressable', `${title}. unread. Progress`)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.findAll((node) => node.type === 'Text').some((node) => words(node).endsWith(` · ${en.nav.progress}`))).toBe(true)
    press(tree, `${title}. unread. Progress`)
    press(tree, 'Open')
    expect(state.push).toHaveBeenCalledWith('/progress')
  })

  it.each([
    ['/streak', '/progress/streak', en.nav.progress], ['/', '/', en.nav.today],
    ['/calendar', '/calendar', en.nav.calendar], ['/profile', '/profile', en.nav.profile],
    ['/', '/habits/a12b34cd-1234-4567-89ab-123456789abc', en.notifications.habit, 'a12b34cd-1234-4567-89ab-123456789abc'], ['/chat', '/', en.nav.today],
    ['/calendar-sync?mode=review', '/calendar?mode=review', en.nav.calendar],
  ])('navigates from detail %s to the target after closing', async (url, destination, labelTarget, habitId: string | null = null) => {
    sheetTestControls.defer(true)
    const onClose = vi.fn()
    const tree = render(<NotificationDetailModal open notification={createMockNotification({ url, habitId })}
      onClose={onClose} onMarkAsRead={vi.fn()} onDelete={vi.fn()} />)
    const label = en.notifications.openIn.replace('{target}', labelTarget)
    const target = hosts(tree, 'Pressable').find((node) => node.props.accessibilityLabel === label || node.findAll((child) => child.type === 'Text' && child.props.children === label).length > 0)!
    TestRenderer.act(() => target.props.onPress?.())

    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
    expect(state.push).not.toHaveBeenCalled()
    expect(useUIStore.getState().aiConversationOpen).toBe(false)

    await TestRenderer.act(async () => { sheetTestControls.completeDismissal(); await Promise.resolve() })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(state.push).toHaveBeenCalledWith(destination)
    expect(state.push).toHaveBeenCalledTimes(1)
    expect(useUIStore.getState().aiConversationOpen).toBe(url === '/chat')
    if (url === '/chat') {
      const [path] = vi.mocked(apiClient).mock.calls[0]!
      const requestUrl = new URL(path, 'https://example.test')
      expect(requestUrl.pathname).toBe(API.proactive.current)
      expect(JSON.parse(requestUrl.searchParams.get('clientContext')!)).toMatchObject({ platform: 'mobile' })
    } else {
      expect(apiClient).not.toHaveBeenCalled()
    }
    expect(useChatStore.getState().messages).toEqual(url === '/chat'
      ? [expect.objectContaining({ role: 'ai', content: createMockProactiveItem().text })]
      : [])
  })

  it.each([
    ['en', '5 min ago · Calendar'],
    ['pt-BR', 'há 5 min · Calendário'],
  ])('renders the complete detail metadata with one middle dot in %s', (locale, metadata) => {
    state.locale = locale
    vi.setSystemTime(new Date('2026-09-06T12:00:00Z'))
    state.notifications = [createMockNotification({
      title: 'Reminder', url: '/calendar', isRead: false, createdAtUtc: '2026-09-06T11:55:00Z',
    })]
    const messages = locale === 'en' ? en : pt
    const tree = render()
    press(tree, `Reminder. ${messages.notifications.unread}. ${messages.nav.calendar}`)
    const renderedText = hosts(tree, 'Text').map((node) =>
      React.Children.toArray(node.props.children as React.ReactNode)
        .filter((child) => typeof child === 'string' || typeof child === 'number').join(''),
    )
    expect(renderedText).toContain(metadata)
  })
})
