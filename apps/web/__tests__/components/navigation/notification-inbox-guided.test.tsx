import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query'
import { notificationKeys } from '@orbit/shared/query'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { resolveMotionPreset } from '@orbit/shared/theme'
import type { NotificationItem } from '@orbit/shared/types/notification'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { NotificationDeleteNotice } from '@/components/navigation/notification-delete-notice'
import { fetchJson } from '@/lib/api-fetch'
import { resetPendingNotificationDeletesForTests } from '@orbit/shared/utils/pending-notification-deletes'
import { useAppToastStore } from '@/stores/app-toast-store'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')

const actionMocks = vi.hoisted(() => ({
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  deleteNotification: vi.fn(),
  deleteAllNotifications: vi.fn(),
  subscribePush: vi.fn(),
  unsubscribePush: vi.fn(),
}))
const view = vi.hoisted(() => ({ locale: 'en' as 'en' | 'pt-BR', reducedMotion: false, wide: false, pathname: '/notifications', push: vi.fn(), goBack: vi.fn() }))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: view.push }), usePathname: () => view.pathname }))
vi.mock('next-intl', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = { en: (await import('@orbit/shared/i18n/en.json')).default, 'pt-BR': (await import('@orbit/shared/i18n/pt-BR.json')).default }
  return { useTranslations: () => createTranslator({ locale: view.locale, messages: messages[view.locale] }) }
})
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => view.goBack }))
vi.mock('@/lib/api-fetch', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/api-fetch')>()), fetchJson: vi.fn() }))
vi.mock('@/app/actions/notifications', () => actionMocks)
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

let queryClient: QueryClient

function seed(items: NotificationItem[]) {
  const response = { items, unreadCount: items.filter((item) => !item.isRead).length }
  queryClient.setQueryData(notificationKeys.lists(), response)
  vi.mocked(fetchJson).mockResolvedValue(response)
}

function serve(items: NotificationItem[]) {
  vi.mocked(fetchJson).mockResolvedValue({ items, unreadCount: items.filter((item) => !item.isRead).length })
}

function mount() {
  return render(<QueryClientProvider client={queryClient}><NotificationBell /><NotificationInbox /><NotificationDeleteNotice /></QueryClientProvider>)
}

async function advance(milliseconds: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) })
}

async function chooseInboxAction(optionsLabel: string, label: string) {
  await act(async () => {
    fireEvent.pointerDown(screen.getByRole('button', { name: optionsLabel }), { button: 0, ctrlKey: false })
    await vi.dynamicImportSettled()
  })
  fireEvent.click(screen.getByRole('menuitem', { name: label }))
}

const rowName = (title: string, state: 'read' | 'unread') => `${title}. Time to complete your habit! 618d ago. ${state}`
const rowNames = () => within(screen.getByRole('list', { name: view.locale === 'en' ? 'Alerts' : 'Avisos' })).getAllByRole('button')
  .map((button) => button.getAttribute('aria-label') ?? '').filter((name) => !name.startsWith(view.locale === 'en' ? 'Delete' : 'Apagar'))
const marks = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-unread-mark]')]
const three = () => [
  createMockNotification({ id: 'first', title: 'First', isRead: false }),
  createMockNotification({ id: 'second', title: 'Second', isRead: false }),
  createMockNotification({ id: 'third', title: 'Third', isRead: true }),
]

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(PINNED_TEST_TIME)
  vi.clearAllMocks()
  view.locale = 'en'
  view.reducedMotion = false
  view.wide = false
  view.pathname = '/notifications'
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? view.reducedMotion : view.wide && /min-width/.test(query),
    media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  }))
  useAppToastStore.setState({ currentToast: null, queue: [] })
  resetPendingNotificationDeletesForTests()
  focusManager.setFocused(true)
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  seed(three())
  const success = { ok: true as const, data: undefined }
  for (const action of [actionMocks.markNotificationRead, actionMocks.markAllNotificationsRead, actionMocks.deleteNotification, actionMocks.deleteAllNotifications]) action.mockResolvedValue(success)
})

afterEach(() => {
  cleanup()
  resetPendingNotificationDeletesForTests()
  queryClient.clear()
  focusManager.setFocused(undefined)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the count of the Avisos bell', () => {
  it('shows the count of the bell with no roll', () => {
    const { container } = mount()
    seed(three().map((item) => ({ ...item, isRead: true })).slice(0, 2).concat(createMockNotification({ id: 'third', title: 'Third', isRead: false })))
    return advance(0).then(() => {
      expect(screen.getByRole('img', { name: 'Alerts, 1 unread' })).toBeInTheDocument()
      expect(container.querySelector('[data-count-motion]')).toBeNull()
      expect(container.querySelector('[data-count-roll]')).toBeNull()
    })
  })
})

describe('the Avisos inbox on the Orbit logic', () => {
  it('opens a new notice with view and delete', async () => {
    seed([createMockNotification({ id: 'habit', title: 'Walk', isRead: false, url: '/habits/abc', habitId: 'abc' })])
    mount()
    const row = screen.getByRole('button', { name: /^Walk\./ })
    actionMocks.markNotificationRead.mockReturnValue(new Promise(() => {}))
    fireEvent.click(row)
    fireEvent.click(row)
    await advance(0)
    const dialogs = screen.getAllByRole('dialog')
    expect(dialogs).toHaveLength(1)
    const actions = within(dialogs[0]!).getAllByRole('button').map((button) => button.textContent)
    expect(actions).toContain(en.notifications.delete)
    expect(actions).not.toContain(en.notifications.markAsRead)
    expect(actionMocks.markNotificationRead).toHaveBeenCalledExactlyOnceWith('habit', null)
    const open = within(dialogs[0]!).getByRole('button', { name: 'Open' })
    fireEvent.click(open)
    expect(view.push).toHaveBeenCalledWith('/habits/abc')
  })

  it('makes a deleted row leave with the list exit, shows the notice, and undo returns the same row to the same place', async () => {
    const { container } = mount()
    const order = rowNames()
    fireEvent.click(screen.getByRole('button', { name: 'Delete: Second' }))
    expect(rowNames()).toEqual([rowName('First', 'unread'), rowName('Third', 'read')])
    const leaving = container.querySelector<HTMLElement>('.k-virtual-row[inert]')!
    expect(within(leaving).getByText('Second')).toBeInTheDocument()
    expect(container.querySelectorAll('.k-virtual-row:not([inert])')).toHaveLength(2)
    await advance(0)
    expect(screen.getByText(en.notifications.deleteQueued)).toBeInTheDocument()
    await advance(resolveMotionPreset('list-exit').exitDuration)
    expect(container.querySelectorAll('.k-virtual-row')).toHaveLength(2)
    expect(actionMocks.deleteNotification).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: en.notifications.deleteUndo }))
    expect(rowNames()).toEqual(order)
    expect([...container.querySelectorAll('[data-row-key]')].map((item) => item.querySelector('[data-notification-title]')!.textContent)).toEqual(['First', 'Second', 'Third'])
    await advance(6000)
    expect(actionMocks.deleteNotification).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('brings a new notification with no entrance and keeps every mounted row, and a delete that commits keeps them too', async () => {
    const { container } = mount()
    const row = (title: string) => [...container.querySelectorAll<HTMLElement>('[data-row-key]')].find((item) => item.querySelector('[data-notification-title]')?.textContent === title)!
    const firstBefore = row('First')
    const thirdBefore = row('Third')
    const fresh = createMockNotification({ id: 'new', title: 'New', isRead: false })
    seed([fresh, ...three()])
    await advance(0)
    expect(rowNames()).toEqual([rowName('New', 'unread'), rowName('First', 'unread'), rowName('Second', 'unread'), rowName('Third', 'read')])
    expect(row('First')).toBe(firstBefore)
    expect(row('Third')).toBe(thirdBefore)
    expect(row('New').style.opacity).toBe('')
    const newBefore = row('New')

    serve([fresh, ...three().filter((item) => item.id !== 'second')])
    fireEvent.click(screen.getByRole('button', { name: 'Delete: Second' }))
    await advance(6000)
    expect(actionMocks.deleteNotification).toHaveBeenCalledTimes(1)
    await advance(0)
    expect(rowNames()).toEqual([rowName('New', 'unread'), rowName('First', 'unread'), rowName('Third', 'read')])
    expect(row('First')).toBe(firstBefore)
    expect(row('Third')).toBe(thirdBefore)
    expect(row('New')).toBe(newBefore)
  })

  it('shows the current message with retry when a delete fails', async () => {
    actionMocks.deleteNotification.mockResolvedValue({ ok: false, error: 'Server error', status: 500, sessionRefreshFailed: false })
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Delete: Second' }))
    await advance(5000)
    await advance(0)
    expect(screen.getByText(en.notifications.deleteError)).toBeInTheDocument()
    expect(rowNames()).toEqual([rowName('First', 'unread'), rowName('Second', 'unread'), rowName('Third', 'read')])
    actionMocks.deleteNotification.mockResolvedValue({ ok: true as const, data: undefined })
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await advance(5000)
    expect(actionMocks.deleteNotification).toHaveBeenCalledTimes(2)
    expect(actionMocks.deleteNotification.mock.calls.map((call) => call[0])).toEqual(['second', 'second'])
  })

  it.each(['/social', '/public-profile/ana', '/u/ana'])('renders no notification that targets %s', (url) => {
    seed([createMockNotification({ id: 'retired', title: 'Retired', isRead: false, url }), createMockNotification({ id: 'kept', title: 'Kept', isRead: false })])
    mount()
    expect(rowNames()).toEqual([rowName('Kept', 'unread')])
    expect(screen.queryByText('Retired')).toBeNull()
    expect(screen.getByRole('img', { name: 'Alerts, 1 unread' })).toBeInTheDocument()
  })

  it('never rolls the first count that the inbox loads on a cold start', async () => {
    queryClient.removeQueries({ queryKey: notificationKeys.lists() })
    serve(three())
    const { container } = render(<QueryClientProvider client={queryClient}><NotificationBell /></QueryClientProvider>)
    expect(screen.getByRole('img', { name: 'Alerts' })).toBeInTheDocument()
    await advance(0)
    expect(screen.getByRole('img', { name: 'Alerts, 2 unread' })).toBeInTheDocument()
    expect(container.querySelector('[data-count-motion]')).toBeNull()
    expect(container.querySelector('[data-count-roll]')).toBeNull()
  })

})
