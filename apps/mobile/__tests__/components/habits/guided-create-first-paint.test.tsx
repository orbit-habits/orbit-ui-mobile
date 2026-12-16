import { appConfigSchema, type AppConfig } from '@orbit/shared/types/config'
import { createMockConfigResponse } from '@orbit/shared/__tests__/factories'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { i18n } from '@/lib/i18n'
import { renderNavigation } from '../ui/navigation-render'

const state = vi.hoisted(() => ({
  create: vi.fn(), update: vi.fn(), saved: null as Record<string, unknown> | null, completed: vi.fn(), push: vi.fn(), replace: vi.fn(), phraseRead: vi.fn(), subCreate: vi.fn(),
  detailPending: false, detailFetching: false, detailError: null as Error | null, refetchDetail: vi.fn(), showError: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params), i18n: { language: i18n.language } }),
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: state.push, replace: state.replace, back: vi.fn(), canGoBack: () => true }), useIsFocused: () => true, useLocalSearchParams: () => ({}) }))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: vi.fn() }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { timeZone: 'UTC', uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5, hasProAccess: true } }),
  useHasProAccess: () => true,
}))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: state.showError, showSuccess: vi.fn(), showInfo: vi.fn() }) }))
vi.mock('@/hooks/use-create-habit', () => ({ useCreateHabit: () => ({ mutateAsync: state.create, isPending: false }) }))
vi.mock('@/hooks/use-create-sub-habit', () => ({ useCreateSubHabit: () => ({ mutateAsync: state.subCreate, isPending: false }) }))
vi.mock('@/hooks/use-update-habit', () => ({ useUpdateHabit: () => ({ mutateAsync: state.update, isPending: false }) }))
vi.mock('@/hooks/use-habit-queries', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-habit-queries')>(),
  useHabitDetail: (id: string | null) => ({ data: id ? state.saved ?? undefined : undefined, isPending: state.detailPending, isFetching: state.detailFetching, error: state.detailError, refetch: state.refetchDetail, retry: state.refetchDetail }),
}))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-habit-phrase-read', () => ({ useHabitPhraseRead: () => ({ mutateAsync: state.phraseRead, isPending: false }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: (_enabled: boolean, onToggle: () => void) => ({ toggleReminder: onToggle, showNotice: false, requestPermission: vi.fn() }) }))
vi.mock('@/hooks/use-tags', () => ({
  useTags: () => ({ tags: [] }), useSuggestTags: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateTag: () => ({ mutateAsync: vi.fn(), isPending: false }), useUpdateTag: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteTag: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/components/habits/goal-linking-field', () => ({ GoalLinkingField: () => null, useLinkableGoals: () => ({ data: [], isSuccess: true, isLoading: false, isError: false, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-checklist-templates', () => ({
  useChecklistTemplates: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn(), captureGuidedFlowCompleted: state.completed }))

const config = vi.hoisted(() => ({ resolved: undefined as AppConfig | undefined, flags: undefined as Record<string, boolean> | undefined }))
vi.mock('@/hooks/use-flag', async (importOriginal) => importOriginal())
vi.mock('@/hooks/use-config', async () => {
  const { DEFAULT_CONFIG: fallback } = await import('@orbit/shared/types/config')
  return { useConfig: () => ({ resolvedConfig: config.resolved, lastKnownFlags: config.flags, config: config.resolved ?? fallback }) }
})

type Tree = ReturnType<typeof renderNavigation>
const heading = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityRole === 'header').map((node) => (typeof node.props.children === 'string' ? node.props.children : ''))[0] ?? ''
const guidedInput = (tree: Tree) => tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === ptBR.habits.flow.what.label)
const loaded = (guided: boolean) => appConfigSchema.parse(createMockConfigResponse({ orbit_guided_flows: { enabled: guided, planRequirement: null } }))
const modal = () => <QueryClientProvider client={new QueryClient()}><CreateHabitModal open onClose={vi.fn()} /></QueryClientProvider>

beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
  config.resolved = undefined
  config.flags = undefined
})

describe('the create habit entry before the config has loaded', () => {
  it('opens on the guided question from the first paint, not the classic form', () => {
    const tree = renderNavigation(modal())
    expect(heading(tree)).toBe(ptBR.habits.flow.what.question)
    expect(guidedInput(tree)).toBeDefined()
    tree.unmount()
  })

  it('keeps the same guided flow on screen when the config arrives with the flag on', () => {
    const tree = renderNavigation(modal())
    const before = guidedInput(tree)
    config.resolved = loaded(true)
    tree.update(modal())
    expect(heading(tree)).toBe(ptBR.habits.flow.what.question)
    expect(guidedInput(tree)).toBe(before)
    tree.unmount()
  })

  it('shows the classic form only when a loaded config turns the flag off', () => {
    config.resolved = loaded(false)
    const tree = renderNavigation(modal())
    expect(guidedInput(tree)).toBeUndefined()
    tree.unmount()
  })
})

describe('the create habit entry with the last known flags of the device', () => {
  it('opens on the classic form from the first paint when the device last saw the flag off, and keeps it when the config arrives off', () => {
    config.flags = { orbit_guided_flows: false }
    const tree = renderNavigation(modal())
    expect(guidedInput(tree)).toBeUndefined()
    config.resolved = loaded(false)
    tree.update(modal())
    expect(guidedInput(tree)).toBeUndefined()
    tree.unmount()
  })

  it('opens on the guided question from the first paint when the device last saw the flag on, and keeps it when the config arrives on', () => {
    config.flags = { orbit_guided_flows: true }
    const tree = renderNavigation(modal())
    const before = guidedInput(tree)
    expect(before).toBeDefined()
    config.resolved = loaded(true)
    tree.update(modal())
    expect(guidedInput(tree)).toBe(before)
    tree.unmount()
  })
})
