import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { TodayTop } from '@/components/today/today-top'
import { CalendarOptions } from '@/app/(app)/calendar/_components/calendar-options'
import { useUIStore } from '@/stores/ui-store'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { DestinationShell } from '@/components/shell/destination-shell'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { seedRenderedAccount } from '@/stores/auth-store'
import { setCurrentTheme } from '@/stores/theme-store'
import { updateThemePreference } from '@/lib/actions/profile'
import { useShellStore } from '@/stores/shell-store'

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useParams: () => ({}), useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: createMockProfile() }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
vi.mock('@/hooks/use-keyboard-shortcuts', () => ({ useKeyboardShortcuts: () => {} }))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null }))
vi.mock('@/lib/actions/profile', () => ({ updateThemePreference: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showPersistentError: vi.fn() }) }))

beforeEach(() => {
  vi.clearAllMocks()
  seedRenderedAccount('theme-action-account')
  useUIStore.setState({ astraConversationOpen: false })
  setCurrentTheme('dark')
  useShellStore.setState(useShellStore.getInitialState())
})

const theme = (client: QueryClient) => client.getQueryData(profileKeys.detail())

function mount(wide: boolean, content: (client: QueryClient) => ReactNode) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: wide, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  const client = new QueryClient()
  client.setQueryData(profileKeys.detail(), createMockProfile({ themePreference: 'dark' }))
  render(<QueryClientProvider client={client}>{content(client)}</QueryClientProvider>)
  return client
}

it.each(['expanded sidebar', 'collapsed sidebar', 'profile top'])('flips theme, target icon and action name from the %s', (placement) => {
  const wide = placement !== 'profile top'
  if (placement === 'collapsed sidebar') useShellStore.setState({ sidebarCollapsed: true })
  const client = mount(wide, () => wide ? <DestinationShell onCreate={vi.fn()}><h1>Today</h1></DestinationShell> : <ThemeToggle />)
  const button = screen.getByRole('button', { name: 'settings.theme.switchToLight' })
  expect(button.querySelector('.tabler-icon-sun')).not.toBeNull()
  expect(button).toHaveAttribute('title', 'settings.theme.switchToLight')
  fireEvent.click(button)
  expect(screen.getByRole('button', { name: 'settings.theme.switchToDark' })).toBe(button)
  expect(button.querySelector('.tabler-icon-moon')).not.toBeNull()
  expect(theme(client)).toMatchObject({ themePreference: 'light' })
  expect(updateThemePreference).toHaveBeenLastCalledWith({ themePreference: 'light' }, 'theme-action-account')
  expect(document.documentElement).toHaveClass('light')
  fireEvent.click(button)
  expect(button).toHaveAccessibleName('settings.theme.switchToLight')
  expect(button.querySelector('.tabler-icon-sun')).not.toBeNull()
  expect(theme(client)).toMatchObject({ themePreference: 'dark' })
})

it.each([
  ['list menu of Today', 'Options', 'menuitem', () => <TodayTop value="today" onChange={noop} menu={todayProps} />],
  ['options of the calendar', 'calendar.options', 'button', () => <CalendarOptions onPickMonth={noop} />],
] as const)('flips the theme from the %s on a phone', async (_placement, trigger, role, content) => {
  const user = userEvent.setup()
  const client = mount(false, content)
  await user.click(screen.getByRole('button', { name: trigger }))
  await waitForLazyContent()
  await user.click(await screen.findByRole(role, { name: 'settings.theme.switchToLight' }))
  await waitFor(() => expect(theme(client)).toMatchObject({ themePreference: 'light' }))
  expect(updateThemePreference).toHaveBeenLastCalledWith({ themePreference: 'light' }, 'theme-action-account')
})

const noop = () => {}
const todayProps = {
  dayName: 'Wednesday', numericDate: '8 Apr', rowDate: { weekday: '', date: '8 Apr' }, isTodaySelected: true, nextDisabled: false,
  previousLabel: 'Previous', nextLabel: 'Next', goToTodayLabel: 'Today', moreLabel: 'Options', searchLabel: 'Search', selectLabel: 'Select',
  collapseLabel: 'Collapse', allCollapsed: false, refreshLabel: 'Refresh', completedLabel: 'Completed',
  showCompleted: false, isFetching: false, onGoToPreviousDay: noop, onGoToNextDay: noop,
  onGoToToday: noop, onSearch: noop, onToggleSelect: noop, onToggleCollapse: noop,
  onRefresh: noop, onToggleCompleted: noop,
}

it('keeps the Astra conversation open when changing appearance from the sidebar', () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  useUIStore.setState({ astraConversationOpen: true })
  const client = new QueryClient()
  render(<QueryClientProvider client={client}><DestinationShell onCreate={vi.fn()} conversationOpen conversationLabel="Astra" conversation={<textarea aria-label="Astra draft" defaultValue="Keep this draft" />}><h1>Today</h1></DestinationShell></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'settings.theme.switchToLight' }))
  expect(useUIStore.getState().astraConversationOpen).toBe(true)
  expect(screen.getByRole('textbox', { name: 'Astra draft' })).toHaveValue('Keep this draft')
})
