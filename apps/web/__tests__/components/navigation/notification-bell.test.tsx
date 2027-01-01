import { afterEach, beforeAll, beforeEach, describe, it, expect, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { renderToStaticMarkup } from 'react-dom/server'
import { Trash2 } from '@/components/ui/icons'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { resetPendingNotificationDeletesForTests } from '@orbit/shared/utils/pending-notification-deletes'
import { ShellWide } from '@/components/shell/shell-wide'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { NotificationDeleteNotice } from '@/components/navigation/notification-delete-notice'
import { resolveWebThemeVariables } from '@/lib/theme-dom'

const state = vi.hoisted(() => ({
  notifications: [] as NotificationItem[], unreadCount: 0, isLoading: false, isError: false,
  locale: 'en', pathname: '/', push: vi.fn(), back: vi.fn(), refetch: vi.fn(), mark: vi.fn(), markAll: vi.fn(),
  remove: vi.fn(), clear: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: state.push }), usePathname: () => state.pathname,
}))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => state.back }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('next-intl', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const translators = {
    en: createTranslator({ locale: 'en', messages: (await import('@orbit/shared/i18n/en.json')).default }),
    'pt-BR': createTranslator({ locale: 'pt-BR', messages: (await import('@orbit/shared/i18n/pt-BR.json')).default }),
  }
  return { useTranslations: () => translators[state.locale === 'pt-BR' ? 'pt-BR' : 'en'] }
})
vi.mock('@/hooks/use-notifications', async (original) => ({
  useOlderNotifications: (await original<typeof import('@/hooks/use-notifications')>()).useOlderNotifications,
  useNotifications: () => ({ ...state, data: { items: state.notifications, unreadCount: state.unreadCount } }),
  useMarkNotificationRead: () => ({ mutate: state.mark }),
  useMarkAllNotificationsRead: () => ({ mutate: state.markAll }),
  useDeleteNotification: () => ({ mutate: state.remove, mutateAsync: async (id: string) => state.remove(id) }),
  useDeleteAllNotifications: () => ({ mutate: state.clear }),
}))

function showInbox(element = <><NotificationInbox /><NotificationDeleteNotice /></>) {
  const queryClient = new QueryClient()
  return render(element, {
    wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
  })
}
function deleteFromSheet(title: string) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${title}\\.`) }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^(Delete|Apagar)$/ }))
}
function seed(count: number) {
  state.notifications = Array.from({ length: count }, (_, index) => createMockNotification({
    id: String(index), title: `Alert ${index}`, url: '/progress', isRead: false,
  }))
  state.unreadCount = count
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  resetPendingNotificationDeletesForTests()
  Object.assign(state, { notifications: [], unreadCount: 0, isLoading: false, isError: false, locale: 'en', pathname: '/' })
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
  cleanup()
  resetPendingNotificationDeletesForTests()
  vi.useRealTimers()
})

describe('alerts', () => {
  let textStyles: string
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    const compiled = await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })
    const rules: string[] = []
    compiled.root.walkRules((rule) => {
      if (rule.selector.startsWith('.text-')) {
        rule.walkDecls('color', (declaration) => { rules.push(`${rule.selector} { color: ${declaration.value}; }`) })
      }
    })
    textStyles = rules.join('\n')
  })

  it.each(['/social?tab=buddies', '/public-profile/123', '/u/example'])(
    'hides retired %s from the inbox and badge while preserving active rows', async (url) => {
      state.notifications = [
        createMockNotification({ id: 'streak', title: 'Streak saved', url: '/streak' }),
        createMockNotification({ id: 'retired', title: 'Retired notification', url }),
        createMockNotification({ id: 'celebration', title: 'Achievement earned', isRead: true }),
        createMockNotification({ id: 'unknown', title: 'Unknown destination', url: '/unknown' }),
      ]
      state.unreadCount = 3
      showInbox(<><NotificationBell /><NotificationInbox /></>)
      expect(screen.getByRole('button', { name: 'Alerts, 2 unread' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Retired notification\./ })).not.toBeInTheDocument()
      for (const title of ['Streak saved', 'Achievement earned', 'Unknown destination']) {
        expect(screen.getByRole('button', { name: new RegExp(`^${title}\\.`) })).toBeInTheDocument()
      }
      fireEvent.pointerDown(screen.getByRole('button', { name: en.notifications.options }), { button: 0, ctrlKey: false })
      await act(async () => { await vi.dynamicImportSettled() })
      fireEvent.click(screen.getByRole('menuitem', { name: en.notifications.markAllReadMenu }))
      expect(state.markAll).toHaveBeenCalledOnce()
    },
  )

  it('shows the empty inbox and no unread badge when every row is retired', () => {
    state.notifications = ['/social?tab=buddies', '/public-profile/123', '/u/example'].map(
      (url, index) => createMockNotification({ id: `retired-${index}`, url }),
    )
    state.unreadCount = 3
    const { container } = showInbox(<><NotificationBell /><NotificationInbox /></>)
    expect(screen.getByRole('button', { name: 'Alerts' })).toBeInTheDocument()
    expect(container.querySelector('[data-notification-dot]')).toBeNull()
    expect(screen.getByRole('heading', { name: en.notifications.empty })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.notifications.options })).not.toBeInTheDocument()
  })

  it.each(['dark', 'light'].flatMap((mode) =>
    ['row words', 'detail body', 'detail metadata'].map((field) => ({ mode, field })),
  ))('resolves rendered $field to fg2 in $mode', ({ mode, field }) => {
    vi.setSystemTime(new Date('2026-09-06T12:00:00Z'))
    state.notifications = [createMockNotification({ title: 'Reminder', body: 'Time for a walk',
      url: '/calendar', isRead: false, createdAtUtc: '2026-09-06T11:55:00Z' })]
    showInbox()
    const stylesheet = document.createElement('style')
    stylesheet.textContent = `${textStyles}\n${readFileSync('app/kit.css', 'utf8').match(/\.k-txt small \{[^}]+\}/)?.[0] ?? ''}`
    document.head.append(stylesheet)
    try {
      const row = screen.getByRole('button', { name: /^Reminder\. .*Calendar\. unread$/ })
      const rowLabels = { 'row words': 'Time for a walk 5 min ago · Calendar' }
      let element: HTMLElement
      if (field === 'detail body' || field === 'detail metadata') {
        fireEvent.click(row)
        element = field === 'detail body' ? screen.getAllByText('Time for a walk').at(-1)!
          : screen.getByText('5 min ago · Calendar')
      } else {
        element = within(row).getByText(rowLabels[field as keyof typeof rowLabels])
      }
      const renderedColor = getComputedStyle(element).color
      expect(renderedColor, field).toBe(field === 'row words' ? 'var(--fg-3)' : 'var(--fg-2)')
      const theme = resolveWebThemeVariables('purple', mode as 'dark' | 'light')
      const foreground = theme[renderedColor.slice(4, -1) as `--${string}`]!
      const surfaces = field.startsWith('detail') ? [[theme['--bg-elev']!]]
        : [[theme['--bg']!]]
      for (const layers of surfaces) expect(contrastOnSurface(foreground, layers)).toBeGreaterThanOrEqual(4.5)
    } finally {
      stylesheet.remove()
    }
  })

  it.each(['dark', 'light'] as const)('shows the global focus indicator on the open and delete controls of a row, readable on the page in %s', (mode) => {
    seed(2)
    showInbox()
    const stylesheet = document.createElement('style')
    stylesheet.textContent = readFileSync('app/globals.css', 'utf8').match(/\n\s*:focus-visible\s*(\{[^}]+\})/)?.[1]?.replace(/^/, 'button:focus-visible ') ?? ''
    try {
      document.head.append(stylesheet)
      fireEvent.keyDown(document, { key: 'Tab' })
      const theme = resolveWebThemeVariables('purple', mode)
      for (const name of [/^Alert 0\. .*Progress\. unread$/, 'Delete: Alert 0']) {
        const control = screen.getByRole('button', { name })
        control.focus()
        expect(control).toHaveFocus()
        expect(control.matches('button:focus-visible'), String(name)).toBe(true)
        const outline = (stylesheet.sheet!.cssRules[0] as CSSStyleRule).style.getPropertyValue('outline')
        expect(outline, String(name)).toContain('2px solid')
        const color = outline.match(/var\(([^)]+)\)/)![1] as `--${string}`
        expect(color).toBe('--primary')
        expect(contrastOnSurface(theme[color]!, [theme['--bg']!]), String(name)).toBeGreaterThanOrEqual(3)
      }
    } finally {
      stylesheet.remove()
    }
  })


  it('uses canonical ghost list and read actions and a destructive detail delete', async () => {
    seed(1)
    showInbox()
    expect(screen.getByRole('button', { name: 'Delete: Alert 0' })).toBeInTheDocument()
    fireEvent.pointerDown(screen.getByRole('button', { name: en.notifications.options }), { button: 0, ctrlKey: false })
    await act(async () => { await vi.dynamicImportSettled() })
    for (const name of [en.notifications.markAllReadMenu, en.notifications.deleteAll]) {
      expect(screen.getByRole('menuitem', { name })).toBeInTheDocument()
    }
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'close-overlay' }))
    fireEvent.click(screen.getByRole('button', { name: /^Alert 0\. .*Progress\. unread$/ }))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: en.notifications.markAsRead })).toBeNull()
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveAttribute('data-variant', 'destructive')
  })

  it.each([
    ['en', 'Mark all as read', 'Mark read'],
    ['pt-BR', 'Marcar todos como lidos', 'Marcar lido'],
  ] as const)('keeps bulk and single read actions distinct in %s', async (locale, bulkLabel, singleLabel) => {
    state.locale = locale
    seed(1)
    showInbox()

    const messages = locale === 'en' ? en : pt
    expect(messages.notifications.markAllReadMenu).toBe(bulkLabel)
    fireEvent.pointerDown(screen.getByRole('button', { name: messages.notifications.options }), { button: 0, ctrlKey: false })
    await act(async () => { await vi.dynamicImportSettled() })
    expect(screen.getByRole('dialog', { name: messages.notifications.title })).toBeInTheDocument()
    expect(within(screen.getByRole('menu', { name: messages.notifications.title })).getByRole('menuitem', { name: bulkLabel })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'close-overlay' }))
    fireEvent.click(screen.getByRole('button', { name: /^Alert 0\./ }))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: singleLabel })).toBeNull()
    expect(state.mark).toHaveBeenCalledExactlyOnceWith('0')
    expect(bulkLabel).not.toBe(singleLabel)
  })

  it('identifies the queued delete with a neutral trash glyph beside undo', async () => {
    seed(1)
    showInbox()
    deleteFromSheet('Alert 0')
    await act(async () => { await vi.dynamicImportSettled() })
    const notice = screen.getByRole('group', { name: 'The alert left the list.' })
    const expected = document.createElement('div')
    expected.innerHTML = renderToStaticMarkup(<Trash2 size={20} />)
    expect(notice.querySelector('svg')?.innerHTML).toBe(expected.querySelector('svg')!.innerHTML)
    expect(notice).toHaveAttribute('data-kind', 'neutral')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })
  it.each(['en', 'pt-BR'])('renders the inbox bell once in the wide sidebar in %s', (locale) => {
    state.locale = locale
    state.pathname = '/notifications'
    seed(2)
    const messages = locale === 'en' ? en : pt
    const { container } = render(<QueryClientProvider client={new QueryClient()}><ShellWide conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }} items={[]} activeId="hoje" navLabel="Navigation" notifications={<NotificationBell />}><NotificationInbox /></ShellWide></QueryClientProvider>)
    const indicators = screen.getAllByRole('img', { name: messages.notifications.bellWithCount.replace('{count}', '2') })
    expect(indicators).toHaveLength(1)
    expect(container.querySelector('[data-shell-sidebar]')).toContainElement(indicators[0]!)
    expect(container.querySelector('section [data-notification-dot]')).toBeNull()
  })
  it('renders the standalone bell passively on the current inbox route', () => {
    state.pathname = '/notifications'
    render(<NotificationBell />)
    expect(screen.queryByRole('button', { name: 'Alerts' })).toBeNull()
    expect(screen.getByRole('img', { name: 'Alerts' })).toBeInTheDocument()
  })
  it('pushes the inbox and keeps zero absent', () => {
    const { container } = render(<NotificationBell />)
    fireEvent.click(screen.getByRole('button', { name: 'Alerts' }))
    expect(state.push).toHaveBeenCalledWith('/notifications')
    expect(container.querySelector('[data-notification-dot]')).toBeNull()
    expect(screen.queryByText('0')).toBeNull()
  })

  it.each([1, 9, 25])('renders a point on the bell, with the unread total %s in its name, while loading', (count) => {
    state.unreadCount = count
    state.isLoading = true
    const { container } = render(<NotificationBell />)
    const point = container.querySelector<HTMLElement>('[data-notification-dot]')!
    expect(point).toHaveAttribute('aria-hidden', 'true')
    expect(point.className).not.toMatch(/--primary/)
    expect(point.className).toContain('--fg-1')
    expect(screen.getByRole('button', { name: `Alerts, ${count} unread` })).toContainElement(point)
    expect(screen.queryByText(String(count))).toBeNull()
  })

  it('renders an empty inbox without an action and returns through the back affordance', () => {
    showInbox()
    expect(screen.getByRole('heading', { name: 'Nothing to see here' })).toBeInTheDocument()
    expect(screen.queryByText('Delete all')).toBeNull()
    expect(screen.queryByText(en.notifications.markAllReadMenu)).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('button', { name: en.notifications.options })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.common.backToToday }))
    expect(state.back).toHaveBeenCalledWith('/')
  })

  it('draws one loading list of 8 lines and exposes loading', () => {
    state.isLoading = true
    const { container } = showInbox()
    const bar = screen.getByRole('progressbar', { name: 'Loading...' })
    expect(bar).toHaveAttribute('aria-busy', 'true')
    expect(container.querySelectorAll('.k-load-line')).toHaveLength(8)
    expect(screen.queryByRole('heading', { name: 'Nothing to see here' })).toBeNull()
  })

  it('offers retry after a load failure', () => {
    state.isError = true
    showInbox()
    expect(screen.getByRole('heading', { name: en.notifications.loadError })).toBeInTheDocument()
    expect(screen.getByText(en.notifications.loadErrorNext)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    expect(state.refetch).toHaveBeenCalledOnce()
  })

  it('draws the notices near the screen from the first one, with no way to load more', () => {
    seed(50)
    showInbox()
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Alert 0')
    expect(rows.length).toBeLessThan(50)
    expect(screen.queryByText(/load more/i)).toBeNull()
  })

  it('distinguishes unread without colour and marks it on open', () => {
    seed(1)
    const view = showInbox()
    const row = screen.getByRole('listitem')
    expect(row).toHaveClass('k-unread')
    expect(row.querySelector('[data-notification-title]')).toHaveStyle({ fontWeight: 600 })
    fireEvent.click(screen.getByRole('button', { name: /^Alert 0\. .*Progress\. unread$/ }))
    expect(state.mark).toHaveBeenCalledExactlyOnceWith('0')
    view.rerender(<><NotificationInbox /><NotificationDeleteNotice /></>)
    expect(screen.queryByRole('button', { name: 'Mark read' })).toBeNull()
    expect(row).not.toHaveClass('k-unread')
    expect(row.querySelector('[data-notification-title]')).toHaveStyle({ fontWeight: 400 })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'close-overlay' }))
    fireEvent.click(screen.getByRole('button', { name: /^Alert 0\..*read$/ }))
    expect(state.mark).toHaveBeenCalledTimes(1)
  })

  it.each(['en', 'pt-BR'])('announces the title, read state and habit destination in %s', (locale) => {
    state.locale = locale
    const messages = locale === 'en' ? en : pt
    state.notifications = [createMockNotification({ title: 'Reminder', url: '/', habitId: 'a12b34cd-1234-4567-89ab-123456789abc', isRead: false })]
    state.unreadCount = 1
    const view = showInbox()
    expect(screen.getByRole('button', { name: new RegExp(`^Reminder\\. .*${messages.notifications.habit}\\. ${messages.notifications.unread}$`) })).toBeInTheDocument()
    state.notifications[0] = { ...state.notifications[0]!, isRead: true }
    view.rerender(<NotificationInbox />)
    expect(screen.getByRole('button', { name: new RegExp(`^Reminder\\. .*${messages.notifications.habit}\\. ${messages.notifications.read}$`) })).toBeInTheDocument()
  })

  it('marks all read and removes the header action at zero', async () => {
    seed(2)
    const view = showInbox()
    await chooseInboxAction(en.notifications.markAllReadMenu)
    view.rerender(<NotificationInbox />)
    expect(screen.queryByRole('button', { name: en.notifications.markAllReadMenu })).toBeNull()
    expect(screen.getAllByRole('button', { name: /^Alert \d\. .*\. read$/ })).toHaveLength(2)
    fireEvent.pointerDown(screen.getByRole('button', { name: en.notifications.options }), { button: 0, ctrlKey: false })
    await act(async () => { await vi.dynamicImportSettled() })
    expect(screen.getByRole('menuitem', { name: 'Delete all' })).toBeInTheDocument()
  })

  it('deletes through the sibling row action and offers undo until its delete commits', () => {
    seed(2)
    showInbox()
    const body = screen.getByRole('button', { name: /^Alert 0\. .*Progress\. unread$/ })
    const remove = screen.getByRole('button', { name: 'Delete: Alert 0' })
    expect(remove.parentElement).toBe(body.parentElement)
    expect(body.contains(remove)).toBe(false)
    fireEvent.click(remove)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: /^Alert 1\. .*Progress\. unread$/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Alert 0\. .*Progress\. unread$/ })).toBeNull()
    expect(state.remove).not.toHaveBeenCalled()
    void act(() => vi.advanceTimersByTime(4000))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('button', { name: /^Alert 0\. .*Progress\. unread$/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    void act(() => vi.advanceTimersByTime(5000))
    expect(state.remove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete: Alert 0' }))
    void act(() => vi.advanceTimersByTime(5000))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Alert 0\. .*Progress\. unread$/ })).toBeNull()
    expect(state.remove).toHaveBeenCalledOnce()
  })

  it.each([
    ['en', 'All 50 alerts leave the list. There is no way to undo this.'],
    ['pt-BR', 'Os 50 avisos saem da lista. Não há como desfazer.'],
  ])('confirms the full scope and irreversible clear in %s, asks first, and clears pending undo', async (locale, confirmBody) => {
    state.locale = locale
    seed(50)
    const messages = locale === 'en' ? en : pt
    const view = showInbox()
    await chooseInboxAction(messages.notifications.deleteAll)
    expect(screen.getByText(confirmBody)).toBeInTheDocument()
    const actions = screen.getByRole('dialog').querySelector<HTMLElement>('[data-slot="action-row"]')!
    expect(actions).toHaveClass('k-ways-row')
    expect(actions.querySelectorAll('.orbit-pill-action')).toHaveLength(2)
    for (const pill of actions.querySelectorAll('.orbit-pill-action')) expect(pill).toHaveAttribute('data-size', 'sm')
    expect(state.clear).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: messages.common.cancel }))
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Alert 0')
    deleteFromSheet('Alert 0')
    await chooseInboxAction(messages.notifications.deleteAll)
    fireEvent.click(screen.getByRole('button', { name: messages.notifications.deleteAllAction }))
    view.rerender(<><NotificationInbox /><NotificationDeleteNotice /></>)
    expect(screen.getByRole('heading', { name: messages.notifications.empty })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: messages.notifications.deleteUndo })).toBeNull()
    void act(() => vi.advanceTimersByTime(5000))
    expect(state.remove).not.toHaveBeenCalled()
  })

  it.each([
    ['en', 'The alert leaves the list. There is no way to undo this.'],
    ['pt-BR', 'O aviso sai da lista. Não há como desfazer.'],
  ])('names the one visible alert in the clear confirmation in %s', async (locale, confirmBody) => {
    state.locale = locale
    seed(1)
    const messages = locale === 'en' ? en : pt
    showInbox()
    await chooseInboxAction(messages.notifications.deleteAll)
    expect(screen.getByText(confirmBody)).toBeInTheDocument()
  })

  it('groups the small intrinsic detail actions at the trailing edge', () => {
    seed(1)
    showInbox()
    fireEvent.click(screen.getByRole('button', { name: /^Alert 0\. .*Progress\. unread$/ }))
    const row = screen.getByRole('dialog').querySelector('[data-slot="sheet-actions"]')!.firstElementChild as HTMLElement
    expect(row).toHaveAttribute('data-slot', 'action-row')
    expect(row).toHaveClass('k-ways-row')
    expect([...row.children].map((button) => button.getAttribute('aria-label') ?? button.textContent))
      .toEqual(['Open', en.notifications.delete])
    for (const button of row.querySelectorAll('button')) {
      expect(button).toHaveAttribute('data-size', 'sm')
      expect(button.style.width).toBe('fit-content')
      expect(button.textContent).not.toBe('')
    }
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
    showInbox()
    const row = screen.getByRole('button', { name: new RegExp(`^${title}\\. .*Progress\\. unread$`) })
    expect(within(row).getByText(/ · Progress$/)).toBeInTheDocument()
    fireEvent.click(row)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Open' }))
    expect(state.push).toHaveBeenCalledWith('/progress')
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
    showInbox()
    fireEvent.click(screen.getByRole('button', {
      name: new RegExp(`^Reminder\\. .*${messages.nav.calendar}\\. ${messages.notifications.unread}$`),
    }))
    expect(screen.getByText(metadata, { exact: true }).textContent).toBe(metadata)
  })
})

async function chooseInboxAction(label: string) {
  const messages = state.locale === 'en' ? en : pt
  fireEvent.pointerDown(screen.getByRole('button', { name: messages.notifications.options }), { button: 0, ctrlKey: false })
  await act(async () => { await vi.dynamicImportSettled() })
  fireEvent.click(screen.getByRole('menuitem', { name: label }))
}
