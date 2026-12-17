import React, { type ComponentProps, type ReactNode } from 'react'
import { expect, it, vi } from 'vitest'
import RootLayout from '@/app/_layout'
import type { useChatComposer } from '@/hooks/use-chat-composer'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

const counts = vi.hoisted(() => ({ shell: 0, tabBar: 0, page: 0 }))
vi.mock('expo-router', () => ({ DarkTheme: { colors: {} }, DefaultTheme: { colors: {} }, ThemeProvider: ({ children }: { children?: ReactNode }) => children, useGlobalSearchParams: () => ({}), usePathname: () => '/', useSegments: () => ['(tabs)'], useRouter: () => ({}) }))
vi.mock('react-i18next', () => ({ initReactI18next: { type: '3rdParty', init: () => {} }, useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@sentry/react-native', () => ({ wrap: (component: unknown) => component }))
vi.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: ({ children }: { children?: ReactNode }) => children }))
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
vi.mock('expo-linking', () => ({ useLinkingURL: () => null }))
vi.mock('expo-router/react-navigation', () => ({}))
vi.mock('expo-image-picker', () => ({}))
vi.mock('expo-image-manipulator', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-crypto', () => ({}))
vi.mock('expo/fetch', () => ({}))
vi.mock('@/lib/chat-image', () => ({}))
vi.mock('@/lib/providers', async () => {
  const { QueryClient, QueryClientProvider } = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
  return { Providers: ({ children }: { children?: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>, useCaptureReady: () => false }
})
vi.mock('@/components/shell/shell-412', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/shell/shell-412')>()
  return { Shell412: (props: ComponentProps<typeof original.Shell412>) => { counts.shell++; return <original.Shell412 {...props} /> } }
})
vi.mock('@/components/navigation/destination-tab-bar', () => ({ DestinationTabBar: () => { counts.tabBar++; return null } }))
vi.mock('@/components/navigation/root-stack-screens', () => ({ RootStackScreens: () => { counts.page++; return null } }))
vi.mock('@/components/chat/conversation', async () => {
  const { TextInput } = await vi.importActual<typeof import('react-native')>('react-native')
  return { AstraConversation: ({ chat }: { chat: ReturnType<typeof useChatComposer> }) =>
    <TextInput testID="draft" accessibilityHint={chat.messages.at(-1)?.content} value={chat.input} onChangeText={chat.setInput} /> }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({}), useHasProAccess: () => false }))
vi.mock('@/hooks/use-habit-queries', () => ({ useHabits: () => ({}), useHabitDetail: () => ({}), useHabitCountLoaded: () => ({ count: 0, isLoaded: false }) }))
vi.mock('@/stores/auth-store', () => ({ useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) => selector({ isAuthenticated: true }) }))
vi.mock('@/hooks/use-gamification', () => ({ useGamificationProfile: () => ({ crossedStreakMilestones: [], newAchievements: [] }) }))
vi.mock('@/hooks/use-speech-to-text', () => ({ useSpeechToText: () => ({ transcript: '', error: null, clearError: () => {}, recordingDuration: 0 }) }))
vi.mock('@/hooks/use-onboarding-flush', () => ({ useOnboardingFlush: () => {} }))
vi.mock('@/hooks/use-timezone-auto-sync', () => ({ useTimezoneAutoSync: () => {} }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-push-notifications', () => ({ PushNotificationsProvider: ({ children }: { children?: ReactNode }) => children }))
vi.mock('@/components/onboarding/onboarding-actions-context', () => ({ useLiveOnboardingActions: () => ({}) }))
vi.mock('@/components/shell/push-habit-create', () => ({ PushHabitCreate: () => null }))
vi.mock('@/components/global-overlays', () => ({ OverlayLayer: () => null }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark', surfaces: { elevated: {}, screen: {} } }) }))

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
const resetCounts = () => Object.assign(counts, { shell: 0, tabBar: 0, page: 0 })

it('renders no shell, tab bar or Hoje for 5 typed characters and 5 streamed tokens', async () => {
  useUIStore.setState({ astraConversationOpen: true })
  let tree!: import('react-test-renderer').ReactTestRenderer
  await TestRenderer.act(() => { tree = TestRenderer.create(React.createElement(RootLayout)) })
  const field = () => tree.root.findAll(node => typeof node.type === 'string' && node.props.testID === 'draft')[0]!

  resetCounts()
  for (const value of ['O', 'Or', 'Orb', 'Orbi', 'Orbit']) await TestRenderer.act(() => { (field().props.onChangeText as (next: string) => void)(value) })
  expect(field().props.value).toBe('Orbit')
  expect.soft(counts).toEqual({ shell: 0, tabBar: 0, page: 0 })

  await TestRenderer.act(() => {
    useChatStore.getState().addMessage({ id: 'reply', role: 'ai', content: '', timestamp: new Date() })
    useChatStore.getState().setStreamingMessageId('reply')
  })
  resetCounts()
  for (const token of 'abcde') await TestRenderer.act(() => { useChatStore.getState().appendToMessageContent('reply', token) })
  expect(field().props.accessibilityHint).toBe('abcde')
  expect.soft(counts).toEqual({ shell: 0, tabBar: 0, page: 0 })
  await TestRenderer.act(() => tree.unmount())
})
