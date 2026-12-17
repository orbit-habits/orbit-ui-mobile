import { type ComponentProps, type ReactNode } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import AppLayout from '@/app/(app)/layout'
import type { useChatComposer } from '@/hooks/use-chat-composer'
import { useAuthStore } from '@/stores/auth-store'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

const counts = vi.hoisted(() => ({ shell: 0, tabBar: 0, page: 0 }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useParams: () => ({}), useSearchParams: () => new URLSearchParams(), useRouter: () => ({ prefetch: vi.fn(), refresh: vi.fn() }) }))
vi.mock('next/dynamic', () => ({ default: () => ({ chat }: { chat?: ReturnType<typeof useChatComposer> }) => chat
  ? <input aria-label="draft" data-reply={chat.messages.at(-1)?.content} value={chat.input} onChange={event => chat.setInput(event.target.value)} />
  : null }))
vi.mock('@/components/shell/shell-wide', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/shell/shell-wide')>()
  return { ShellWide: (props: ComponentProps<typeof original.ShellWide>) => { counts.shell++; return <original.ShellWide {...props} /> } }
})
vi.mock('@/components/navigation/bottom-tab-bar', () => ({ BottomTabBar: () => { counts.tabBar++; return null } }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useHabits: () => ({}), useHabitDetail: () => ({}), useHabitCountLoaded: () => ({ count: 0, isLoaded: false }) }))
vi.mock('@/lib/providers', () => ({ Providers: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/lib/account-event-connection', () => ({ AccountEventConnection: () => null }))
vi.mock('@/app/(app)/today-provider', () => ({ TodayProvider: ({ children }: { children: ReactNode }) => children, useToday: () => '2026-09-12' }))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null, CommandPaletteBackground: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/motion/route-transition-shell', () => ({ RouteTransitionShell: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/navigation/notification-bell', () => ({ NotificationBell: () => null }))
vi.mock('@/components/ui/theme-toggle', () => ({ ThemeToggle: () => null }))
vi.mock('@/components/ui/trial-expired-modal', () => ({ TrialExpiredModal: () => null }))
vi.mock('@/components/ui/expiry-warning', () => ({ ExpiryWarning: () => null }))
vi.mock('@/hooks/use-gamification', () => ({ useGamificationProfile: () => ({ crossedStreakMilestones: [], newAchievements: [] }) }))

function Page() { counts.page++; return null }
const page = <Page />
const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
const resetCounts = () => Object.assign(counts, { shell: 0, tabBar: 0, page: 0 })

it('renders no shell, tab bar or Hoje for 5 typed characters and 5 streamed tokens', async () => {
  useAuthStore.setState({ isAuthenticated: true })
  useUIStore.setState({ astraConversationOpen: true })
  render(<QueryClientProvider client={queryClient}><AppLayout>{page}</AppLayout></QueryClientProvider>)
  await act(async () => {})
  const field = screen.getByLabelText('draft')

  resetCounts()
  for (const value of ['O', 'Or', 'Orb', 'Orbi', 'Orbit']) await act(async () => { fireEvent.change(field, { target: { value } }) })
  expect(field).toHaveValue('Orbit')
  expect.soft(counts).toEqual({ shell: 0, tabBar: 0, page: 0 })

  await act(async () => {
    useChatStore.getState().addMessage({ id: 'reply', role: 'ai', content: '', timestamp: new Date() })
    useChatStore.getState().setStreamingMessageId('reply')
  })
  resetCounts()
  for (const token of 'abcde') await act(async () => { useChatStore.getState().appendToMessageContent('reply', token) })
  expect(field).toHaveAttribute('data-reply', 'abcde')
  expect.soft(counts).toEqual({ shell: 0, tabBar: 0, page: 0 })
})
