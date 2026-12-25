import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { HabitDetail } from '@orbit/shared/types/habit'
import { formatAPIDate } from '@orbit/shared/utils'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'

const state = vi.hoisted(() => ({
  online: true,
  profile: null as Record<string, unknown> | null,
  detail: null as HabitDetail | null,
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() },
}))

vi.mock('next/navigation', () => ({
  usePathname: () => '/', useParams: () => ({}),
  useRouter: () => state.router, useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/app/(app)/today-provider', () => ({ useToday: () => formatAPIDate(new Date()) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: state.profile }), useHasProAccess: () => true }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: state.online }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => false, useIsDesktop: () => false }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showPersistentError: vi.fn(), showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn() }) }))
vi.mock('@/hooks/use-habit-queries', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-habit-queries')>(),
  useHabitDetail: () => ({ data: state.detail, isLoading: false, isPending: false, isError: false, error: null, refetch: vi.fn().mockResolvedValue(undefined) }),
  useHabitLogs: () => ({ data: [] }),
  useHabitMetrics: () => ({ data: undefined, isLoading: false, isError: false }),
}))
vi.mock('@/hooks/use-habit-logging', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-habit-logging')>(),
  useLogHabit: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useSkipHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/hooks/use-delete-habit', () => ({ useDeleteHabit: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-duplicate-habit', () => ({ useDuplicateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-reorder-habits', () => ({ useReorderHabits: () => ({ mutate: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-move-habit-parent', () => ({ useMoveHabitParent: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-update-checklist', () => ({ useUpdateChecklist: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }) }))
vi.mock('@/hooks/use-update-habit', () => ({ useUpdateHabit: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-create-habit', () => ({ useCreateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-create-sub-habit', () => ({ useCreateSubHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-reschedule-suggestion', () => ({ useRescheduleSuggestion: () => ({ suggestion: null, error: null, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-correct-habit-dose', () => ({ useCorrectHabitDose: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-habit-phrase-read', () => ({ useHabitPhraseRead: () => ({ mutateAsync: vi.fn().mockResolvedValue(null), isPending: false }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: (_enabled: boolean, onToggle: () => void) => ({ toggleReminder: onToggle, showNotice: false, requestPermission: vi.fn() }) }))
vi.mock('@/hooks/use-tags', () => ({
  useTags: () => ({ tags: [] }), useSuggestTags: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateTag: () => ({ mutateAsync: vi.fn(), isPending: false }), useUpdateTag: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteTag: () => ({ mutateAsync: vi.fn(), isPending: false }), useAssignTags: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/components/habits/use-linkable-goals', () => ({ useLinkableGoals: () => ({ data: [], isSuccess: true, isLoading: false, isError: false, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-checklist-templates', () => ({
  useChecklistTemplates: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }),
  useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn(), captureGuidedFlowCompleted: vi.fn() }))

type Locale = 'en' | 'pt-BR'
const messagesOf = (locale: Locale) => (locale === 'en' ? en : ptBR)

function mount(children: ReactNode, locale: Locale) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<NextIntlClientProvider locale={locale} messages={messagesOf(locale)} timeZone="UTC"><QueryClientProvider client={client}>{children}</QueryClientProvider></NextIntlClientProvider>)
}

const flow = () => document.querySelector('[data-flow-screen]')
const sentenceWords = () => document.querySelectorAll('[data-flow-screen] [data-sentence-word]')

beforeEach(() => {
  state.online = true
  state.profile = createMockProfile({ timeZone: 'UTC', hasProAccess: true })
  state.detail = { ...makeHabitDetail(), title: 'Correr', linkedGoals: [], slipAlertEnabled: false, tags: [] } as HabitDetail
  vi.useFakeTimers({ now: new Date('2026-11-13T12:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe.each(['pt-BR', 'en'] as const)('the entries of habit detail open the guided flow in %s', (locale) => {
  const messages = messagesOf(locale)

  it('opens the edit flow on the sentence of the habit from the pencil', async () => {
    mount(<HabitDetailScreen habitId="habit-1" />, locale)
    expect(flow()).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.habits.editHabit })) })
    await waitFor(() => expect(flow()).not.toBeNull())
    expect(sentenceWords().length).toBeGreaterThan(0)
  })

  it('opens the create flow on the question of the name from Add sub-habit', async () => {
    mount(<HabitDetailScreen habitId="habit-1" />, locale)
    expect(flow()).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.habits.detail.addSubHabit })) })
    await waitFor(() => expect(flow()).not.toBeNull())
    expect(screen.getByLabelText(messages.habits.flow.what.label)).toBeInTheDocument()
  })
})
