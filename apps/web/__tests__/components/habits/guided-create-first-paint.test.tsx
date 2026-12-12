import { appConfigSchema } from '@orbit/shared/types/config'
import { createMockConfigResponse } from '@orbit/shared/__tests__/factories'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'

const state = vi.hoisted(() => ({
  locale: 'pt-BR' as 'en' | 'pt-BR', flag: true, online: true, clock24: true,
  create: vi.fn(), update: vi.fn(), saved: null as Record<string, unknown> | null, detail: null as Record<string, unknown> | null,
  completed: vi.fn(), push: vi.fn(), replace: vi.fn(), phraseRead: vi.fn(), subCreate: vi.fn(),
  detailPending: false, detailFetching: false, detailError: null as Error | null, refetchDetail: vi.fn(),
}))

function lookup(messages: Record<string, unknown>, key: string): string {
  const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages)
  return typeof value === 'string' ? value : key
}

vi.mock('next-intl', () => ({
  useLocale: () => state.locale,
  useTranslations: () => (key: string, values?: Record<string, string | number>) =>
    lookup(state.locale === 'en' ? en : ptBR, key).replaceAll(/\{(\w+)\}/g, (_match, name: string) => `${values?.[name] ?? ''}`),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: state.push, replace: state.replace, back: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: state.online }) }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { timeZone: 'UTC', uses24HourClock: state.clock24, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5, hasProAccess: true } }),
  useHasProAccess: () => true,
}))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn() }) }))
vi.mock('@/hooks/use-create-habit', () => ({ useCreateHabit: () => ({ mutateAsync: state.create, isPending: false }) }))
vi.mock('@/hooks/use-create-sub-habit', () => ({ useCreateSubHabit: () => ({ mutateAsync: state.subCreate, isPending: false }) }))
vi.mock('@/hooks/use-update-habit', () => ({ useUpdateHabit: () => ({ mutateAsync: state.update, isPending: false }) }))
vi.mock('@/hooks/use-habit-queries', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-habit-queries')>(),
  useHabitDetail: () => ({ data: state.detail ?? undefined, isPending: state.detailPending, isFetching: state.detailFetching, error: state.detailError, refetch: state.refetchDetail, retry: state.refetchDetail }),
}))
vi.mock('@/hooks/use-habits', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-habits')>(),
  useHabitDetail: () => ({ data: state.saved }),
}))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-habit-phrase-read', () => ({ useHabitPhraseRead: () => ({ mutateAsync: state.phraseRead, isPending: false }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: (_enabled: boolean, onToggle: () => void) => ({ toggleReminder: onToggle, showNotice: false, requestPermission: vi.fn() }) }))
vi.mock('@/hooks/use-tags', () => ({
  useTags: () => ({ tags: [] }), useSuggestTags: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateTag: () => ({ mutateAsync: vi.fn(), isPending: false }), useUpdateTag: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteTag: () => ({ mutateAsync: vi.fn(), isPending: false }), useAssignTags: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/components/habits/checklist-templates', () => ({ ChecklistTemplates: () => null }))
vi.mock('@/components/habits/goal-linking-field', () => ({ GoalLinkingField: () => null, useLinkableGoals: () => ({ data: [], isSuccess: true, isLoading: false, isError: false, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-checklist-templates', () => ({
  useChecklistTemplates: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn(), captureGuidedFlowCompleted: state.completed }))

const config = vi.hoisted(() => ({ resolved: undefined as unknown, flags: undefined as Record<string, boolean> | undefined }))
vi.mock('@/hooks/use-flag', async (importOriginal) => importOriginal())
vi.mock('@/hooks/use-config', async () => {
  const { DEFAULT_CONFIG: fallback } = await import('@orbit/shared/types/config')
  return { useConfig: () => ({ resolvedConfig: config.resolved, lastKnownFlags: config.flags, config: config.resolved ?? fallback }) }
})

const guidedFlow = () => document.querySelector('[data-flow-screen] [data-question-flow]')
const classicCreate = () => screen.queryByRole('button', { name: /habits?\.create|Criar/ })
const loaded = (guided: boolean) => appConfigSchema.parse(createMockConfigResponse({ orbit_guided_flows: { enabled: guided, planRequirement: null } }))
const modal = () => <QueryClientProvider client={new QueryClient()}><CreateHabitModal open onOpenChange={vi.fn()} /></QueryClientProvider>

beforeEach(() => {
  state.locale = 'pt-BR'
  state.online = true
  config.resolved = undefined
  config.flags = undefined
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
})
afterEach(() => { vi.unstubAllGlobals() })

describe('the create habit entry before the config has loaded', () => {
  it('opens on the guided question from the first paint, not the classic form', async () => {
    render(modal())
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
    expect(guidedFlow()).not.toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(ptBR.habits.flow.what.question)
    expect(classicCreate()).toBeNull()
  })

  it('keeps the same guided flow on screen when the config arrives with the flag on', async () => {
    const { rerender } = render(modal())
    await waitFor(() => expect(guidedFlow()).not.toBeNull())
    const before = guidedFlow()
    config.resolved = loaded(true)
    rerender(modal())
    expect(guidedFlow()).toBe(before)
    expect(classicCreate()).toBeNull()
  })

  it('shows the classic form only when a loaded config turns the flag off', async () => {
    config.resolved = loaded(false)
    render(modal())
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
    expect(guidedFlow()).toBeNull()
    expect(classicCreate()).toBeInTheDocument()
  })
})

describe('the create habit entry with the last known flags of the device', () => {
  it('opens on the classic form from the first paint when the device last saw the flag off, and keeps it when the config arrives off', async () => {
    config.flags = { orbit_guided_flows: false }
    const { rerender } = render(modal())
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
    expect(guidedFlow()).toBeNull()
    const before = classicCreate()
    expect(before).toBeInTheDocument()
    config.resolved = loaded(false)
    rerender(modal())
    expect(guidedFlow()).toBeNull()
    expect(classicCreate()).toBe(before)
  })

  it('opens on the guided question from the first paint when the device last saw the flag on, and keeps it when the config arrives on', async () => {
    config.flags = { orbit_guided_flows: true }
    const { rerender } = render(modal())
    await waitFor(() => expect(guidedFlow()).not.toBeNull())
    const before = guidedFlow()
    config.resolved = loaded(true)
    rerender(modal())
    expect(guidedFlow()).toBe(before)
    expect(classicCreate()).toBeNull()
  })
})
