import { QueryClient } from '@tanstack/react-query'
import { vi } from 'vitest'

export const providersRefreshSession = vi.fn()

vi.mock('expo-font', () => ({ useFonts: () => [true] }))
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: vi.fn(), hideAsync: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@expo-google-fonts/geist', () => ({ Geist_400Regular: '', Geist_500Medium: '', Geist_600SemiBold: '' }))
vi.mock('@expo-google-fonts/geist-mono', () => ({ GeistMono_400Regular: '', GeistMono_500Medium: '' }))
vi.mock('@expo-google-fonts/space-grotesk', () => ({ SpaceGrotesk_500Medium: '', SpaceGrotesk_600SemiBold: '' }))
vi.mock('@/lib/query-client', () => ({
  queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  restoreQueryCache: vi.fn().mockResolvedValue(undefined),
  persistQueryCache: vi.fn().mockResolvedValue(undefined),
  clearPersistedQueryCache: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/stores/auth-store', () => {
  const state = { isAuthenticated: true, user: { userId: 'a' }, initialize: async () => {} }
  const useAuthStore = (select: (snapshot: typeof state) => unknown) => select(state)
  useAuthStore.getState = () => state
  return {
    useAuthStore,
    getSessionGeneration: () => ({ epoch: 0, credentialVersion: 0 }),
    isAuthTransitionInFlight: () => false,
    refreshSession: providersRefreshSession,
  }
})
vi.mock('@/lib/secure-store', () => ({ getToken: () => Promise.resolve('session-token') }))
vi.mock('@/lib/app-version', () => ({ buildAppVersionHeaders: () => ({}) }))
vi.mock('@/stores/onboarding-draft-store', () => ({ useOnboardingDraftHydrated: () => true }))
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
vi.mock('@/lib/theme-provider', async () => await import('../../lib/theme-provider'))
vi.mock('@/lib/i18n', () => ({ i18n: { language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' } }) }))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetData: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/account-event-connection', () => ({ AccountEventConnection: () => null }))
vi.mock('@/lib/session-resume', () => ({ reconcileSessionOnForeground: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/retired-persistent-reminder', () => ({ retirePersistentReminder: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({}) }))
