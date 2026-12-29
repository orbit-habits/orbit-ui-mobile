import { afterEach, describe, expect, it, vi } from 'vitest'
import { View } from 'react-native'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { __setWindowDimensions } from '../../../test-mocks/react-native'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'

const { act, create }: typeof import('react-test-renderer') = require('react-test-renderer')
const inbox = vi.hoisted(() => ({ items: [] as import('@orbit/shared/types/notification').NotificationItem[], state: 'empty', total: 0, deleting: [] as string[] }))
vi.mock('react-native', async (original) => {
  const native = await original<typeof import('react-native')>()
  const { renderedFlatList } = await import('@/__tests__/support/rendered-flat-list')
  return { ...native, FlatList: renderedFlatList(native.View) }
})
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
  notifications: inbox.items, visibleNotifications: inbox.items, visibleUnreadCount: inbox.items.length,
  isLoading: inbox.state === 'loading' || inbox.state === 'retrying', isError: inbox.state === 'error', data: inbox.total ? { totalCount: inbox.total } : undefined, errorUpdateCount: inbox.state === 'retrying' ? 1 : 0, pendingDeleteIds: inbox.deleting, refetch: vi.fn(),
}) }))
vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ push: vi.fn() }), usePathname: () => '/notifications' }))
vi.mock('react-native-safe-area-context', async (original) => ({ ...await original<typeof import('react-native-safe-area-context')>(), SafeAreaView: (await import('react-native')).View }))

afterEach(() => __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 }))

describe('the notices of the inbox', () => {
  it.each([320, 360, 412, 600, 840, 1352])('keeps each row and its delete control at 44 or more, inside the margin and clear of the next row at %s', async (width) => {
    __setWindowDimensions({ width, height: 640, scale: 1, fontScale: 1 })
    inbox.state = 'populated'
    inbox.items = [0, 1, 2].map((index) => createMockNotification({ id: `edge-${index}`, title: `Notice ${index}` }))
    let renderer!: GeometryTree
    await act(() => { renderer = create(<View style={{ width, height: 640 }}><NotificationInbox /></View>) })
    try {
      let rowCount = 0
      const boxes = measureSafeArea(renderer.toJSON(), (host) => host.props.testID === 'notification-unread' ? `row-${rowCount++}`
        : host.props.accessibilityLabel?.startsWith('Delete: Notice') ? `delete-${host.props.accessibilityLabel.slice(-1)}` : undefined, { width, height: 640 })
      for (const index of [0, 1, 2]) {
        const row = boxes.get(`row-${index}`)!
        const remove = boxes.get(`delete-${index}`)!
        expect(row.bottom - row.top).toBeGreaterThanOrEqual(44)
        expect(row.left).toBeGreaterThanOrEqual(0)
        expect(row.left + row.width).toBeLessThanOrEqual(width)
        expect(remove.width).toBeGreaterThanOrEqual(44)
        expect(remove.bottom - remove.top).toBeGreaterThanOrEqual(44)
        expect(remove.left + remove.width).toBeLessThanOrEqual(width)
        if (index) expect(row.top).toBeGreaterThanOrEqual(boxes.get(`row-${index - 1}`)!.bottom)
      }
    } finally { await act(() => renderer.unmount()) }
  })
  it('keeps the error and its retry on the screen while a failed read starts again', async () => {
    inbox.state = 'retrying'
    inbox.items = []
    let renderer!: GeometryTree
    await act(() => { renderer = create(<NotificationInbox />) })
    try {
      const text = JSON.stringify(renderer.toJSON())
      expect(text).toContain('Try again')
      expect(text).not.toContain('Loading')
    } finally { await act(() => renderer.unmount()) }
  })
  it('says how many notices Clear all deletes, with the ones that are not on the screen', async () => {
    Object.assign(inbox, { state: 'populated', items: [createMockNotification({ id: 'shown' })], total: 80, deleting: ['gone'] })
    let renderer!: GeometryTree
    await act(() => { renderer = create(<NotificationInbox />) })
    try {
      const sheet = renderer.root.findAll((node) => typeof node.props.message === 'string' && node.props.destructive === true)[0]!
      expect(sheet.props.message).toContain('79')
    } finally { await act(() => renderer.unmount()); Object.assign(inbox, { total: 0, deleting: [] }) }
  })
})
