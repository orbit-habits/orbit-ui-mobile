import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query'
import { NOTIFICATIONS_REFETCH_INTERVAL, notificationKeys } from '@orbit/shared/query'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { fetchJson } from '@/lib/api-fetch'
import { NotificationDeleteNotice } from '@/components/navigation/notification-delete-notice'
import { resetPendingNotificationDeletesForTests } from '@orbit/shared/utils/pending-notification-deletes'
import { useAuthStore } from '@/stores/auth-store'
import { useAppToastStore } from '@/stores/app-toast-store'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

const actionMocks = vi.hoisted(() => ({
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  deleteNotification: vi.fn(),
  deleteAllNotifications: vi.fn(),
  subscribePush: vi.fn(),
  unsubscribePush: vi.fn(),
}))
const feedback = vi.hoisted(() => ({ showError: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }), usePathname: () => '/notifications',
}))
vi.mock('next-intl', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  return { useTranslations: () => createTranslator({ locale: 'en', messages }) }
})
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/lib/api-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-fetch')>()),
  fetchJson: vi.fn(),
}))
vi.mock('@/app/actions/notifications', () => actionMocks)

let queryClient: QueryClient

function shell(inbox: boolean) {
  return <QueryClientProvider client={queryClient}>
    <NotificationBell />{inbox ? <NotificationInbox /> : null}<NotificationDeleteNotice />
  </QueryClientProvider>
}

async function chooseInboxAction(label: string) {
  await act(async () => {
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Alert options' }), { button: 0, ctrlKey: false })
    await vi.dynamicImportSettled()
  })
  await advance(400)
  fireEvent.click(screen.getByRole('menuitem', { name: label }))
}

function deferredResult() {
  let resolve!: (value: { ok: false; error: string; status: number; sessionRefreshFailed: false }) => void
  const promise = new Promise<{ ok: false; error: string; status: number; sessionRefreshFailed: false }>(
    (resolvePromise) => { resolve = resolvePromise },
  )
  return { promise, reject: () => resolve({ ok: false, error: 'Server error', status: 500, sessionRefreshFailed: false }) }
}

async function advance(milliseconds: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) })
}

async function flushPromises() {
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  useAppToastStore.setState({ showError: feedback.showError, currentToast: null, queue: [] })
  resetPendingNotificationDeletesForTests()
  focusManager.setFocused(true)
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  const response = { items: [createMockNotification({ isRead: false })], unreadCount: 1 }
  queryClient.setQueryData(notificationKeys.lists(), response)
  vi.mocked(fetchJson).mockResolvedValue(response)
  const success = { ok: true as const, data: undefined }
  actionMocks.markNotificationRead.mockResolvedValue(success)
  actionMocks.markAllNotificationsRead.mockResolvedValue(success)
  actionMocks.deleteNotification.mockResolvedValue(success)
  actionMocks.deleteAllNotifications.mockResolvedValue(success)
})

afterEach(() => {
  cleanup()
  resetPendingNotificationDeletesForTests()
  queryClient.clear()
  focusManager.setFocused(undefined)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it.each([412, 1352])('offers both inbox menu actions and small clear-all confirmation actions at %ipx', async (width) => {
  vi.useRealTimers()
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: width >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Infinity),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
  render(shell(true))
  const trigger = screen.getByRole('button', { name: 'Alert options' })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  await waitForLazyContent()
  const menu = await screen.findByRole('menu', { name: 'Alerts' })
  expect(menu).toHaveAttribute('id', trigger.getAttribute('aria-controls'))
  expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Mark all as read', 'Delete all'])
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete all' }))

  const actions = within(screen.getByRole('dialog')).getAllByRole('button').filter(
    (button) => button.closest('[data-slot="action-row"]'),
  )
  expect.soft(actions.map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual(['Cancel', 'Delete'])
  expect.soft(actions.map((button) => button.dataset.variant)).toEqual(['primary', 'destructive'])
  expect.soft(actions.map((button) => button.dataset.size)).toEqual(['sm', 'sm'])
})

it.each([
  ['mark one read', 'markNotificationRead', "Couldn't mark that alert read. Try again."],
  ['mark all read', 'markAllNotificationsRead', "Couldn't mark the alerts read. Try again."],
  ['clear all', 'deleteAllNotifications', "Couldn't delete the alerts. Try again."],
] as const)('announces a rejected %s action and restores the unread cache', async (_label, actionName, message) => {
  const deferred = deferredResult()
  actionMocks[actionName].mockReturnValueOnce(deferred.promise)
  render(shell(true))

  if (actionName === 'markNotificationRead') {
    fireEvent.click(screen.getByRole('button', { name: /unread/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark read' }))
  } else if (actionName === 'markAllNotificationsRead') {
    await chooseInboxAction('Mark all as read')
  } else {
    await chooseInboxAction('Delete all')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  }

  deferred.reject()
  await flushPromises()
  expect(feedback.showError).toHaveBeenCalledWith(message)
  expect(queryClient.getQueryData<{ unreadCount: number }>(notificationKeys.lists())?.unreadCount).toBe(1)
})

it('announces a delayed row delete rejection after the inbox unmounts and keeps undo silent', async () => {
  const deferred = deferredResult()
  actionMocks.deleteNotification.mockReturnValueOnce(deferred.promise)
  const view = render(shell(true))

  fireEvent.click(screen.getByRole('button', { name: 'Delete: Reminder' }))
  await act(async () => { await vi.dynamicImportSettled() })
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  await advance(5000)
  expect(actionMocks.deleteNotification).not.toHaveBeenCalled()
  expect(feedback.showError).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Delete: Reminder' }))
  await advance(5000)
  view.rerender(shell(false))
  deferred.reject()

  await flushPromises()
  await advance(0)
  expect(screen.getByText("Couldn't delete that alert. Try again.")).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  expect(feedback.showError).not.toHaveBeenCalled()
  expect(queryClient.getQueryData<{ unreadCount: number }>(notificationKeys.lists())?.unreadCount).toBe(1)
})

it('runs out the delayed delete failure and holds it while the pointer rests on it', async () => {
  const deferred = deferredResult()
  actionMocks.deleteNotification.mockReturnValueOnce(deferred.promise)
  render(shell(true))

  fireEvent.click(screen.getByRole('button', { name: 'Reminder. Time to complete your habit! 618d ago. unread' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
  await advance(400)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await advance(4600)
  deferred.reject()
  await flushPromises()
  await act(async () => { await vi.dynamicImportSettled() })
  await advance(0)
  const notice = screen.getByText("Couldn't delete that alert. Try again.").closest('[data-kind]')
  if (!notice) throw new Error('Expected the failed delete notice')

  fireEvent.pointerEnter(notice)
  await advance(30000)
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

  fireEvent.pointerLeave(notice)
  await advance(10000)

  expect(screen.queryByText("Couldn't delete that alert. Try again.")).not.toBeInTheDocument()
})

function respondWithAccount(userId: string) {
  vi.mocked(globalThis.fetch).mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ expiresAt: Date.now() + 3600000, userId, refreshFailed: false }),
  } as unknown as Response)
}

async function openDetailForUnreadNotification() {
  useAuthStore.getState().setAuth({ userId: 'user-1', name: 'Ada', email: 'ada@example.com' })
  render(shell(true))
  fireEvent.click(screen.getByRole('button', { name: /unread/ }))
  expect(within(screen.getByRole('dialog')).getByText('Time to complete your habit!')).toBeInTheDocument()
}

it('takes the replaced account notification off the screen instead of holding it open', async () => {
  vi.stubGlobal('fetch', vi.fn())
  await openDetailForUnreadNotification()
  await flushPromises()
  expect(actionMocks.markNotificationRead).toHaveBeenCalledExactlyOnceWith('notif-1', 'user-1')

  respondWithAccount('user-2')
  await act(async () => { await useAuthStore.getState().checkSession() })

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Mark read' })).not.toBeInTheDocument()
  await chooseInboxAction('Delete all')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  respondWithAccount('user-3')
  await act(async () => { await useAuthStore.getState().checkSession() })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(actionMocks.markNotificationRead).toHaveBeenCalledExactlyOnceWith('notif-1', 'user-1')
  vi.unstubAllGlobals()
})

it('keeps the open notification when the same account recovers from a rejected refresh', async () => {
  vi.stubGlobal('fetch', vi.fn())
  await openDetailForUnreadNotification()

  vi.mocked(globalThis.fetch).mockResolvedValue({
    ok: false, status: 401, json: () => Promise.resolve({ refreshFailed: true }),
  } as unknown as Response)
  await act(async () => { await useAuthStore.getState().confirmSessionRefreshFailure() })
  respondWithAccount('user-1')
  await act(async () => { await useAuthStore.getState().recoverSessionRefreshFailure() })

  expect(within(screen.getByRole('dialog')).getByText('Time to complete your habit!')).toBeInTheDocument()
  vi.unstubAllGlobals()
})

it('shares one poll between the shell bell and inbox until the last consumer unmounts', async () => {
  const interval = vi.spyOn(globalThis, 'setInterval')
  const clear = vi.spyOn(globalThis, 'clearInterval')
  const view = render(shell(false))
  await advance(1000)
  view.rerender(shell(true))
  expect.soft(interval.mock.calls.filter(([, delay]) => delay === NOTIFICATIONS_REFETCH_INTERVAL)).toHaveLength(1)
  await advance(NOTIFICATIONS_REFETCH_INTERVAL)
  expect.soft(fetchJson).toHaveBeenCalledTimes(1)
  clear.mockClear()
  view.rerender(shell(false))
  expect.soft(clear).not.toHaveBeenCalled()
  await advance(NOTIFICATIONS_REFETCH_INTERVAL)
  expect.soft(fetchJson).toHaveBeenCalledTimes(2)
  clear.mockClear()
  view.unmount()
  expect(clear).toHaveBeenCalledTimes(1)
  await advance(NOTIFICATIONS_REFETCH_INTERVAL)
  expect(fetchJson).toHaveBeenCalledTimes(2)
})

it('clears the shared interval on focus loss and resumes one poll on focus', async () => {
  render(shell(true))
  const clear = vi.spyOn(globalThis, 'clearInterval')
  await act(async () => { focusManager.setFocused(false) })
  expect.soft(clear).toHaveBeenCalledTimes(1)
  await advance(NOTIFICATIONS_REFETCH_INTERVAL * 2)
  expect(fetchJson).not.toHaveBeenCalled()
  const interval = vi.spyOn(globalThis, 'setInterval')
  await act(async () => { focusManager.setFocused(true) })
  expect.soft(interval.mock.calls.filter(([, delay]) => delay === NOTIFICATIONS_REFETCH_INTERVAL)).toHaveLength(1)
  vi.mocked(fetchJson).mockClear()
  await advance(NOTIFICATIONS_REFETCH_INTERVAL)
  expect(fetchJson).toHaveBeenCalledTimes(1)
})

it('keeps a fresh notification cache on focus and resumes the shared poll', async () => {
  render(shell(true))
  expect(fetchJson).not.toHaveBeenCalled()
  await act(async () => { focusManager.setFocused(false) })
  expect(fetchJson).not.toHaveBeenCalled()
  await act(async () => { focusManager.setFocused(true) })
  expect(fetchJson).not.toHaveBeenCalled()
  await advance(NOTIFICATIONS_REFETCH_INTERVAL)
  expect(fetchJson).toHaveBeenCalledTimes(1)
})

it('does not start a poll when both consumers mount while unfocused', async () => {
  focusManager.setFocused(false)
  const interval = vi.spyOn(globalThis, 'setInterval')
  render(shell(true))
  expect.soft(interval.mock.calls.filter(([, delay]) => delay === NOTIFICATIONS_REFETCH_INTERVAL)).toHaveLength(0)
  await advance(NOTIFICATIONS_REFETCH_INTERVAL)
  expect(fetchJson).not.toHaveBeenCalled()
})

it.each([false, true])('deletes only the selected row with Undo when read is %s', async (isRead) => {
  const selected = createMockNotification({ id: 'selected', title: 'Selected', isRead })
  const sibling = createMockNotification({ id: 'sibling', title: 'Sibling', isRead: false })
  const response = { items: [selected, sibling], unreadCount: isRead ? 1 : 2 }
  queryClient.setQueryData(notificationKeys.lists(), response)
  vi.mocked(fetchJson).mockResolvedValue(response)
  render(shell(true))
  const remove = screen.getByRole('button', { name: 'Delete: Selected' })
  remove.focus()
  fireEvent.click(remove)
  expect(screen.queryByRole('button', { name: /^Selected\./ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Sibling\./ })).toHaveFocus()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getAllByRole('img', { name: 'Alerts, 1 unread' })).toHaveLength(1)
  expect(actionMocks.deleteNotification).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(screen.getByRole('button', { name: /^Selected\./ })).toBeInTheDocument()
  await advance(5000)
  expect(actionMocks.deleteNotification).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Delete: Selected' }))
  await advance(5000)
  expect(actionMocks.deleteNotification).toHaveBeenCalledTimes(1)
  expect(actionMocks.deleteNotification.mock.calls[0]?.[0]).toBe('selected')
  expect(actionMocks.deleteAllNotifications).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: /^Sibling\./ })).toBeInTheDocument()
})

it('keeps focus on the list when its last row is deleted', () => {
  render(shell(true))
  screen.getByRole('button', { name: 'Delete: Reminder' }).focus()
  fireEvent.click(screen.getByRole('button', { name: 'Delete: Reminder' }))
  expect(screen.getByRole('heading', { name: 'Nothing to see here' })).toHaveFocus()
})

it('keeps the error and its retry on the page while a failed first read starts again', async () => {
  queryClient.removeQueries({ queryKey: notificationKeys.lists() })
  vi.mocked(fetchJson).mockRejectedValue(new Error('Server error'))
  render(shell(true))
  await advance(0)
  vi.mocked(fetchJson).mockReturnValue(new Promise(() => {}))
  const retry = screen.getByRole('button', { name: 'Try again' })
  expect(retry).not.toHaveAttribute('aria-busy')
  retry.focus()
  fireEvent.click(retry)
  await advance(0)
  expect(queryClient.isFetching({ queryKey: notificationKeys.lists() })).toBe(1)
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus()
})
