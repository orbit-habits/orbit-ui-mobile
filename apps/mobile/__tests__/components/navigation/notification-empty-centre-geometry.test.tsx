import React from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import en from '@orbit/shared/i18n/en.json'
import { __setWindowDimensions } from '@/test-mocks/react-native'

const inbox: { state: 'empty' | 'error' } = vi.hoisted(() => ({ state: 'empty' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-native-safe-area-context', async (original) => ({
  ...await original<typeof import('react-native-safe-area-context')>(),
  SafeAreaView: (await import('react-native')).View,
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }),
}))
vi.mock('react-i18next', async () => {
  const { testI18n } = await import('@/__tests__/support/i18n')
  return { useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }) }
})
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/hooks/use-notifications', () => ({
  useMarkNotificationRead: () => ({ mutate: vi.fn() }),
  useMarkAllNotificationsRead: () => ({ mutate: vi.fn() }),
  useDeleteNotification: () => ({ mutateAsync: vi.fn() }),
  useDeleteAllNotifications: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0, useNotificationInbox: () => ({
  notifications: [], visibleNotifications: [], visibleUnreadCount: 0,
  isLoading: false, isError: inbox.state === 'error', pendingDeleteIds: [], refetch: vi.fn(),
}) }))
vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ push: vi.fn() }), usePathname: () => '/notifications' }))

const HEIGHT = 640
type Host = ReturnType<GeometryTree['toJSON']>
function words(host: Host | string): string { return typeof host === 'string' ? host : (host.children ?? []).map(words).join('') }
let tree: GeometryTree
afterEach(async () => { await act(() => tree.unmount()) })

it.each([320, 360, 412, 840].flatMap((width) => (['empty', 'error'] as const).map((state) => ({ width, state }))))(
  'shows the $state sentence of the inbox and, on an error, a 44 retry inside the margin at $width px',
  async ({ width, state }) => {
    inbox.state = state
    __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
    await act(() => { tree = create(<NotificationInbox />) })
    const sentence = state === 'error' ? en.notifications.loadError : en.notifications.empty
    const headings = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === sentence)
    expect(headings).toHaveLength(1)
    const boxes = measureSafeArea(tree.toJSON(), (host) => host.props.accessibilityRole === 'button' && (host.props.accessibilityLabel ?? words(host)) === en.common.retry ? 'retry' : undefined, { width, height: HEIGHT })
    if (state === 'empty') { expect(boxes.has('retry')).toBe(false); return }
    const retry = boxes.get('retry')!
    expect(retry.width).toBeGreaterThanOrEqual(44)
    expect(retry.bottom - retry.top).toBeGreaterThanOrEqual(44)
    expect(retry.left).toBeGreaterThanOrEqual(0)
    expect(retry.left + retry.width).toBeLessThanOrEqual(width)
    expect(retry.bottom).toBeLessThanOrEqual(HEIGHT)
  },
)
