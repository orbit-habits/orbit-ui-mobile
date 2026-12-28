vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { ShellWide } from '@/components/shell/shell-wide'
import { DestinationShell } from '@/components/shell/destination-shell'
import { RouteContext } from '@/components/navigation/route-context'
import SearchPage from '@/app/(app)/search/page'
import { useShellStore } from '@/stores/shell-store'
import { useAuthStore } from '@/stores/auth-store'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

const locale = vi.hoisted(() => ({ portuguese: false }))
const navigation = vi.hoisted(() => ({ pathname: '/profile', back: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => navigation, usePathname: () => navigation.pathname, useParams: () => ({}) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { name: props.account, email: props.accountEmail } }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null }))
vi.mock('@/hooks/use-habit-search', () => ({ useHabitSearch: () => ({ text: '', query: '', changeText: vi.fn() }) }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key === 'profile.settingsRows.signOut'
  ? (locale.portuguese ? ptBR : en).profile.settingsRows.signOut : key }))

const props = {
  conversationEntryRow: { label: 'Orbit', onOpen: vi.fn() },
  items: [{ id: 'perfil', href: '/profile', icon: 'perfil', label: 'Perfil' }],
  activeId: 'perfil', navLabel: 'Navigation',
  account: 'A person with a longer account name',
  accountEmail: 'a.person.with.a.long.email.address@example.com',
}
const accountLabel = `${props.account}, ${props.accountEmail}`

beforeEach(() => {
  navigation.pathname = '/profile'
  locale.portuguese = false
  navigation.back.mockClear()
  useShellStore.setState({ sidebarCollapsed: false })
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: /min-width/.test(query), media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })))
})
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear() })

it.each(['shell', 'route', 'both'])('keeps the account menu open through deferred %s navigation focus', async (owner) => {
  const frames = new Map<number, FrameRequestCallback>()
  let frameId = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback)
    return frameId
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  const content = () => {
    const page = <h1>{navigation.pathname === '/' ? 'Today' : 'Profile'}</h1>
    return <>
      {owner !== 'shell' ? <RouteContext /> : null}
      {owner === 'route' ? <ShellWide {...props}>{page}</ShellWide>
        : <DestinationShell onCreate={() => {}}>{page}</DestinationShell>}
    </>
  }
  const rendered = render(content())
  navigation.pathname = '/'
  rendered.rerender(content())
  const trigger = screen.getByRole('button', { name: accountLabel })
  await userEvent.click(trigger)
  await waitForLazyContent()
  const menu = await screen.findByRole('menu', { name: accountLabel })
  const signOut = within(menu).getByRole('menuitem', { name: en.profile.settingsRows.signOut })
  await waitFor(() => expect(signOut).toHaveFocus())
  for (let frame = 0; frame < 4; frame++) {
    await act(async () => {
      const callbacks = [...frames.values()]
      frames.clear()
      for (const callback of callbacks) callback(frame * 16)
    })
  }
  expect(menu).toBeVisible()
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(signOut).toHaveFocus()
  expect(screen.getByRole('heading', { name: 'Today' })).not.toHaveFocus()
  await userEvent.keyboard('{Escape}')
  await waitFor(() => expect(menu).not.toBeInTheDocument())
  expect(trigger).toHaveFocus()
})

it.each([false, true])('dismisses the account menu before leaving search with portuguese=%s', async (portuguese) => {
  locale.portuguese = portuguese
  sessionStorage.setItem('orbit-app-navigation-history', JSON.stringify({ entries: ['/calendar', location.pathname], index: 1 }))
  const user = userEvent.setup()
  render(<ShellWide {...props}><SearchPage /></ShellWide>)
  const trigger = screen.getByRole('button', { name: accountLabel })
  for (const input of ['pointer', '{Enter}']) {
    if (input === 'pointer') await user.click(trigger)
    else await user.keyboard(input)
    expect(await screen.findByRole('menu', { name: accountLabel })).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(navigation.back).not.toHaveBeenCalled()
    expect(trigger).toBeVisible()
    expect(trigger).toHaveFocus()
  }
  await user.keyboard('{Escape}')
  expect(navigation.back).toHaveBeenCalledOnce()
})

it.each([false, true])('opens the account menu by pointer, Enter and Space with collapsed=%s', async (collapsed) => {
  useShellStore.setState({ sidebarCollapsed: collapsed })
  const user = userEvent.setup()
  render(<ShellWide {...props} />)
  const trigger = screen.getByRole('button', { name: accountLabel })
  expect(trigger).not.toHaveAttribute('href')
  expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
  expect(screen.getAllByRole('link', { name: 'Perfil' })).toHaveLength(1)

  for (const input of ['pointer', '{Enter}', ' ']) {
    if (input === 'pointer') await user.click(trigger)
    else { act(() => trigger.focus()); await user.keyboard(input) }
    const menu = await screen.findByRole('menu', { name: accountLabel })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(menu.id).toBe(trigger.getAttribute('aria-controls'))
    expect(within(menu).getByLabelText(props.account)).toBeVisible()
    expect(within(menu).getByText(props.accountEmail)).toBeVisible()
    expect(within(menu).queryByRole('link')).not.toBeInTheDocument()
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1)
    await waitFor(() => expect(within(menu).getByRole('menuitem', { name: en.profile.settingsRows.signOut })).toHaveFocus())
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  }
})

it('dismisses on an outside press and returns focus to the card', async () => {
  render(<ShellWide {...props} />)
  const trigger = screen.getByRole('button', { name: accountLabel })
  await userEvent.click(trigger)
  await screen.findByRole('menu')
  await userEvent.click(screen.getByRole('link', { name: 'Perfil' }))
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  expect(trigger).toHaveFocus()
})

it.each([false, true])('signs out through the existing account command with portuguese=%s', async (portuguese) => {
  locale.portuguese = portuguese
  const logout = vi.fn().mockResolvedValue(undefined)
  const originalLogout = useAuthStore.getState().logout
  useAuthStore.setState({ logout })
  try {
    render(<ShellWide {...props} />)
    expect(logout).not.toHaveBeenCalled()
    fireEvent.pointerDown(screen.getByRole('button', { name: accountLabel }), { button: 0, ctrlKey: false })
    const menu = await screen.findByRole('menu')
    fireEvent.click(within(menu).getByRole('menuitem', { name: (portuguese ? ptBR : en).profile.settingsRows.signOut }))
    // WHY: the sign-out first sends the checks that wait in this browser, so it signs out after that look, https://github.com/orbit-habits/orbit-tickets/issues/3160
    await waitFor(() => expect(logout).toHaveBeenCalledOnce())
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  } finally { useAuthStore.setState({ logout: originalLogout }) }
})

it.each([false, true].flatMap(collapsed => ['dark', 'light'].flatMap(theme => [false, true].map(open => ({ collapsed, theme, open })))))
  ('renders only the Orbit face, its planet in the foreground ink, with collapsed=$collapsed, theme=$theme and open=$open', ({ collapsed, theme, open }) => {
    document.documentElement.classList.toggle('light', theme === 'light')
    useShellStore.setState({ sidebarCollapsed: collapsed })
    try {
      render(<ShellWide {...props} conversationOpen={open} conversationLabel="Conversation" conversation={<button type="button">Close</button>} />)
      const row = screen.getByRole('button', { name: 'Orbit' })
      expect(row.querySelectorAll('svg')).toHaveLength(1)
      const glyph = row.querySelector('svg')!
      expect(glyph).toHaveAttribute('data-asset', 'orbit-mascot')
      expect(glyph).toHaveAttribute('width', '24')
      expect(glyph).toHaveAttribute('height', '18')
      expect(glyph).toHaveAttribute('color', 'var(--fg-1)')
    } finally { document.documentElement.classList.remove('light') }
  })
