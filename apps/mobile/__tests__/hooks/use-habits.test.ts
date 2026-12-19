import { makeEnrichedHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { Switch } from '@/components/ui/switch'
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest'
import { API } from '@orbit/shared/api'
import { MutationObserver, onlineManager, QueryClient, QueryObserver, type MutationFunctionContext, type MutationOptions } from '@tanstack/query-core'
import { QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { createMockGoal, createMockHabitScheduleChild, createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { createApiClientError } from '@orbit/shared'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { buildCalendarDayMap, buildChildrenIndex, buildHabitHistoryMonth, formatAPIDate, getAccountDay, getAllDoneOnDate, hasHabitScheduleOnDate, isHabitCompletedOnDate, normalizeHabits } from '@orbit/shared/utils'
import enMessages from '@orbit/shared/i18n/en.json'
import { gamificationKeys, habitKeys, goalKeys, profileKeys, resetAccountQueries, tagKeys, type HabitDetailUpdates } from '@orbit/shared/query'
import type { CalendarMonthResponse, ChecklistItem, CreateHabitRequest, HabitDetail, HabitScheduleChild, HabitScheduleItem, LogHabitResponse, UpdateHabitRequest } from '@orbit/shared/types/habit'
import type { HabitLog } from '@orbit/shared/types/calendar'
import type { Goal } from '@orbit/shared/types/goal'

import {
  useBulkCreateHabits,
  useBulkDeleteHabits,
  useBulkRestoreHabits,
  useBulkLogHabits,
  useBulkSkipHabits,
  useBulkMoveHabitParent,
  useCreateHabit,
  useCreateSubHabit,
  useDeleteHabit,
  useDuplicateHabit,
  useLogHabit,
  useMoveHabitParent,
  useReorderHabits,
  useRestoreHabit,
  useSkipHabit,
  useUpdateChecklist,
  useUpdateHabit,
} from '@/hooks/use-habits'
import { useReviewReminderStore } from '@/stores/review-reminder-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { setAccountId } from '@/lib/account-scope'
import { flushQueuedMutations, cancelQueuedSkipForUndo } from '@/lib/offline-mutations'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { fetchProfile } from '@/hooks/use-profile'
import * as Sentry from '@sentry/react-native'; import { getModalError } from '@orbit/shared/stores'; import { API_BASE } from '@/lib/api-base'; import { applyPostHogGate } from '@/lib/posthog'; import { enqueue } from '@/lib/offline-queue'; import { useAppToastStore } from '@/stores/app-toast-store'; import { useUIStore } from '@/stores/ui-store'
import type { QueuedMutation } from '@orbit/shared/types/sync'

const TestRenderer = require('react-test-renderer')

const { posthogCapture, fetchMock, sqliteDb } = await vi.hoisted(async () => { process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test'; const { DatabaseSync } = await import('node:sqlite'); return { posthogCapture: vi.fn(), fetchMock: vi.fn(), sqliteDb: new DatabaseSync(':memory:') } })
vi.mock('posthog-react-native', () => ({ PostHog: class { optIn = vi.fn(async () => {}); optOut = vi.fn(async () => {}); identify = vi.fn(); reset = vi.fn(); capture = posthogCapture } })); vi.mock('@react-native-community/netinfo', () => ({ default: { addEventListener: () => () => {}, fetch: () => Promise.resolve({ isConnected: mocks.online, isInternetReachable: mocks.online }) } })); vi.unmock('@/lib/sentry')
vi.mock('expo-sqlite', () => ({ openDatabaseSync: () => ({ execSync: (sql: string) => sqliteDb.exec(sql), runSync: (sql: string, params: import('node:sqlite').SQLInputValue[] = []) => { sqliteDb.prepare(sql).run(...params) }, getAllSync: (sql: string, params: import('node:sqlite').SQLInputValue[] = []) => sqliteDb.prepare(sql).all(...params), getFirstSync: (sql: string, params: import('node:sqlite').SQLInputValue[] = []) => sqliteDb.prepare(sql).get(...params) ?? null, withTransactionSync: (task: () => void) => { sqliteDb.exec('BEGIN'); try { task(); sqliteDb.exec('COMMIT') } catch (error) { sqliteDb.exec('ROLLBACK'); throw error } } }) }))

vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      key === 'errors.api.habitNotScheduled' ? enMessages.errors.api.habitNotScheduled
        : params ? `${key}:${JSON.stringify(params)}` : key,
    i18n: { language: 'en' },
  }),
}))

const storage = vi.hoisted(() => ({
  getItem: vi.fn(() => Promise.resolve(null as string | null)),
  setItem: vi.fn((_key: string, _value: string) => Promise.resolve()),
  removeItem: vi.fn(() => Promise.resolve()),
}))

vi.mock('@react-native-async-storage/async-storage', () => ({ default: storage }))
await applyPostHogGate(true); const queuedMutations = (): QueuedMutation[] => { try { return (sqliteDb.prepare('SELECT * FROM mutation_queue ORDER BY sequence ASC').all() as { id: string; timestamp: number; type: string; endpoint: string; method: 'POST' | 'PUT' | 'DELETE'; payload: string; retries: number; max_retries: number; meta: string | null }[]).map((row) => ({ id: row.id, timestamp: row.timestamp, type: row.type, endpoint: row.endpoint, method: row.method, payload: JSON.parse(row.payload), retries: row.retries, maxRetries: row.max_retries, status: 'pending', dedupeKey: null, targetEntityId: null, clientEntityId: null, dependsOn: [], lastError: null, ...JSON.parse(row.meta ?? '{}') })) } catch { return [] } }

describe('returning profile after other completion writes', () => {
  it.each([
    ['skip', () => useSkipHabit()],
    ['edit bad-habit flag', () => useUpdateHabit()],
    ['delete', () => useDeleteHabit()],
    ['restore', () => useRestoreHabit()],
    ['checklist', () => useUpdateChecklist()],
    ['bulk delete', () => useBulkDeleteHabits()],
    ['bulk skip', () => useBulkSkipHabits()],
  ] as const)('refreshes profile after %s', (_name, useWrite) => {
    mocks.queryClient.invalidateQueries.mockClear()
    const mutation = useWrite() as unknown as MutationConfig<unknown, unknown, unknown>
    const variables = _name === 'edit bad-habit flag' ? { habitId: 'habit-1', data: { title: 'Habit', isBadHabit: false } } : {}
    mutation.onSettled?.({}, null, variables, undefined)

    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })
})

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => {
  advanceAccountGeneration()
  vi.setSystemTime(PINNED_TEST_TIME)
  vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset(); posthogCapture.mockClear(); mocks.online = false; mocks.seq = 0; mocks.runQueuedMutation.mockReset().mockImplementation((options) => mocks.realRun!(options)); mocks.cancelQueuedDeleteForUndo.mockReset().mockImplementation((id) => mocks.realCancelDelete!(id))
  try { sqliteDb.exec('DELETE FROM mutation_queue') } catch {}; useAppToastStore.setState({ currentToast: null, queue: [] }); useUIStore.getState().setLastCreatedHabitId(null); useUIStore.setState({ activeFilters: {}, activeCelebration: null, queuedCelebrations: [], streakCelebration: null, allDoneCelebration: false, allDoneCelebratedDate: '', dailyStreakMomentDate: '' })
})
afterEach(() => vi.useRealTimers())

const mocks = vi.hoisted(() => {
  class OfflineMutationPreflightError extends Error {}

  const state = {
    entries: [] as { key: readonly unknown[]; value: unknown }[],
    tempIds: [] as string[],
  }

  const matchesPrefix = (key: readonly unknown[], prefix: readonly unknown[]) =>
    prefix.every((value, index) => JSON.stringify(key[index]) === JSON.stringify(value))

  const queryClient = {
    setQueryDefaults: vi.fn(),
    cancelQueries: vi.fn(async () => {}),
    getQueryCache: () => ({ find: () => undefined, findAll: () => [], subscribe: vi.fn() }),
    removeQueries: vi.fn(),
    invalidateQueries: vi.fn(async (_filters?: { queryKey: readonly unknown[] }) => {}),
    refetchQueries: vi.fn(async (_filters?: { queryKey: readonly unknown[] }) => {}),
    isFetching: vi.fn(() => 0),
    isMutating: vi.fn(() => 0),
    getQueriesData: vi.fn((filters: { queryKey: readonly unknown[] }) =>
      state.entries
        .filter((entry) => matchesPrefix(entry.key, filters.queryKey))
        .map((entry) => [entry.key, entry.value] as const),
    ),
    setQueriesData: vi.fn((
      filters: { queryKey: readonly unknown[] },
      updater: unknown,
    ) => {
      state.entries = state.entries.map((entry) => {
        if (!matchesPrefix(entry.key, filters.queryKey)) return entry
        return {
          ...entry,
          value: typeof updater === 'function' ? updater(entry.value) : updater,
        }
      })
    }),
    getQueryData: vi.fn((queryKey: readonly unknown[]) =>
      state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(queryKey))?.value,
    ),
    getQueryState: vi.fn(() => ({ isInvalidated: false })),
    setQueryData: vi.fn((
      queryKey: readonly unknown[],
      updater: unknown,
    ) => {
      const index = state.entries.findIndex(
        (entry) => JSON.stringify(entry.key) === JSON.stringify(queryKey),
      )

      if (index >= 0) {
        const current = state.entries[index]
        if (!current) return
        state.entries[index] = {
          ...current,
          value: typeof updater === 'function' ? updater(current.value) : updater,
        }
        return
      }

      state.entries.push({
        key: queryKey,
        value: typeof updater === 'function' ? updater(undefined) : updater,
      })
    }),
  }

  return {
    state,
    queryClient,
    useQuery: vi.fn(),
    useQueryClient: vi.fn(() => queryClient),
    useMutation: vi.fn((config: unknown) => {
      const options = config as MutationOptions<unknown, Error, unknown, unknown>
      const execution: MutationFunctionContext = { client: mocks.useQueryClient() as unknown as QueryClient, meta: undefined, mutationKey: undefined }
      return {
        ...options,
        mutationFn: (variables: unknown, context = execution) => options.mutationFn?.(variables, context),
        onMutate: (variables: unknown, context = execution) => options.onMutate?.(variables, context),
        onSuccess: (result: unknown, variables: unknown, snapshot: unknown, context = execution) => options.onSuccess?.(result, variables, snapshot, context),
        onError: (error: Error, variables: unknown, snapshot: unknown, context = execution) => options.onError?.(error, variables, snapshot, context),
        onSettled: (result: unknown, error: Error | null, variables: unknown, snapshot: unknown, context = execution) => options.onSettled?.(result, error, variables, snapshot, context),
        mutate: mocks.restoreHabitMutate,
      }
    }),
    restoreHabitMutate: vi.fn(),
    cancelQueuedDeleteForUndo: vi.fn((_id: string) => Promise.resolve<'cancelled' | 'replayed' | 'dropped' | 'uncertain'>('cancelled')),
    runQueuedMutation: vi.fn(({ queuedResult, queuedResultFactory }: {
      mutation: { type: string }
      execute: (mutation: { type: string }) => Promise<unknown>
      queuedResult?: unknown
      queuedResultFactory?: (mutationId: string, retained: boolean) => unknown
    }): Promise<unknown> => Promise.resolve(
      queuedResultFactory?.('mutation-1', false) ?? queuedResult ?? {
        queued: true as const,
        queuedMutationId: 'mutation-1',
      },
    )),
    buildQueuedMutation: vi.fn((options) => ({
      id: 'mutation-1',
      timestamp: Date.now(),
      retries: 0,
      maxRetries: 3,
      status: 'pending',
      dependsOn: [],
      lastError: null,
      entityType: null,
      targetEntityId: null,
      clientEntityId: null,
      dedupeKey: null,
      ...options,
    })),
    createQueuedAck: vi.fn((mutationId: string, retained = false) => ({
      queued: true as const,
      queuedMutationId: mutationId,
      ...(retained ? { retained: true as const } : {}),
    })),
    createTempEntityId: vi.fn(() => mocks.state.tempIds.shift() ?? 'offline-habit-fallback'),
    isQueuedResult: vi.fn((value: unknown) => (
      typeof value === 'object' &&
      value !== null &&
      'queued' in value &&
      (value as { queued?: boolean }).queued === true
    )),
    queueOrExecute: vi.fn(),
    OfflineMutationPreflightError,
    withQueuedMarker: vi.fn((value: Record<string, unknown>, mutationId: string) => ({
      ...value,
      queued: true as const,
      queuedMutationId: mutationId,
    })),
    syncWidgetData: vi.fn(async () => {}),
    setLastCreatedHabitId: vi.fn(),
    setStreakCelebration: vi.fn(),
    checkAllDoneCelebration: vi.fn(),
    useRealUIStore: false,
    useRealQueryHooks: false,
    invalidateHabitMutationQueries: vi.fn(async () => {}),
    showSuccess: vi.fn(),
    showError: vi.fn(),
    showInfo: vi.fn(),
    showUndoToast: vi.fn(),
    online: false, seq: 0, realRun: null as ((options: unknown) => Promise<unknown>) | null, realCancelDelete: null as ((id: string) => Promise<'cancelled' | 'replayed' | 'dropped' | 'uncertain'>) | null,
  }
})

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQuery: mocks.useQuery,
    useQueryClient: () => mocks.useRealQueryHooks ? actual.useQueryClient() : mocks.useQueryClient(),
    useMutation: (...parameters: Parameters<typeof actual.useMutation>) => mocks.useRealQueryHooks
      ? actual.useMutation(...parameters) : mocks.useMutation(parameters[0]),
    focusManager: { setEventListener: () => {} },
  }
})

vi.mock('@/stores/auth-store', () => ({ getSessionGeneration: () => ({ epoch: 0, credentialVersion: 0 }), useAuthStore: Object.assign((selector: (state: { isAuthenticated: boolean; user: { userId: string } }) => unknown) => selector({ isAuthenticated: true, user: { userId: 'account-a' } }), { getState: () => ({ isAuthenticated: true, user: { userId: 'account-a' } }), subscribe: () => () => {} }) }))

vi.mock('@/lib/offline-mutations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/offline-mutations')>()
  mocks.realRun = (options: unknown) => actual.runQueuedMutation({ ...(options as Parameters<typeof actual.runQueuedMutation>[0]), mutation: { idempotencyKey: `mutation-${++mocks.seq}`, ...(options as { mutation: Record<string, unknown> }).mutation } as Parameters<typeof actual.runQueuedMutation>[0]['mutation'] }); mocks.realCancelDelete = actual.cancelQueuedDeleteForUndo; mocks.OfflineMutationPreflightError = actual.OfflineMutationPreflightError
  return { ...actual, runQueuedMutation: mocks.runQueuedMutation, createTempEntityId: mocks.createTempEntityId, cancelQueuedDeleteForUndo: mocks.cancelQueuedDeleteForUndo, cancelQueuedSkipForUndo: vi.fn(), executeSkipUndo: vi.fn() }
})

vi.mock('@/lib/orbit-widget', () => ({
  syncWidgetData: mocks.syncWidgetData,
}))

vi.mock('@/lib/habit-mutation-helpers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/habit-mutation-helpers')>(
    '@/lib/habit-mutation-helpers',
  )

  return {
    ...actual,
    invalidateHabitMutationQueries: mocks.invalidateHabitMutationQueries,
  }
})

vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => useAppToastStore.getState() }))

vi.mock('@/hooks/use-undo-toast', () => ({
  useUndoToast: () => (message: string, performRestore: () => void, queuedMutationId?: string) => { mocks.showUndoToast(message, performRestore, queuedMutationId); useAppToastStore.getState().showQueued(message, 'undo.action', performRestore) },
}))

type MutationConfig<TResult, TVariables, TContext> = {
  mutationFn: (variables: TVariables) => Promise<TResult>
  onMutate?: (variables: TVariables) => Promise<TContext> | TContext
  onSuccess?: (data: TResult, variables: TVariables, context: TContext | undefined) => void
  onError?: (error: Error, variables: TVariables, context: TContext | undefined) => void
  onSettled?: (
    data: TResult | undefined,
    error: Error | null,
    variables: TVariables,
    context: TContext | undefined,
  ) => void
}

type AsyncMutationConfig<TResult, TVariables, TContext> = Omit<MutationConfig<TResult, TVariables, TContext>, 'onSuccess'> & {
  onSuccess?: (result: TResult, variables: TVariables, context: TContext | undefined) => Promise<void>
}

type HabitSnapshotContext = {
  previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[]
}

type LogHabitSnapshotContext = HabitSnapshotContext & {
  previousLogs: HabitLog[] | undefined
  previousCalendars: readonly (readonly [readonly unknown[], CalendarMonthResponse | undefined])[]
}

type BulkLogOutcome = {
  results: {
    index: number
    habitId: string
    status: 'Success' | 'Failed'
    logId: string | null
    error: string | null
  }[]
  ambiguousIds: string[]
  offlineFailureIds: string[]
}

type LogHabitVariables = {
  habitId: string
  date?: string
  intent: 'log' | 'unlog'
}

function makeHabit(overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  return {
    id: overrides.id ?? 'habit-1',
    title: overrides.title ?? 'Exercise',
    description: overrides.description ?? null,
    frequencyUnit: overrides.frequencyUnit ?? 'Day',
    frequencyQuantity: overrides.frequencyQuantity ?? 1,
    isBadHabit: overrides.isBadHabit ?? false,
    isCompleted: overrides.isCompleted ?? false,
    isGeneral: overrides.isGeneral ?? false,
    isFlexible: overrides.isFlexible ?? false,
    days: overrides.days ?? [],
    dueDate: overrides.dueDate ?? '2025-01-01',
    dueTime: overrides.dueTime ?? null,
    dueEndTime: overrides.dueEndTime ?? null,
    endDate: overrides.endDate ?? null,
    position: overrides.position ?? 0,
    checklistItems: overrides.checklistItems ?? [],
    createdAtUtc: overrides.createdAtUtc ?? '2025-01-01T00:00:00Z',
    scheduledDates: overrides.scheduledDates ?? ['2025-01-01'],
    isLoggedInRange: overrides.isLoggedInRange ?? false,
    isOverdue: overrides.isOverdue ?? false,
    reminderEnabled: overrides.reminderEnabled ?? false,
    reminderTimes: overrides.reminderTimes ?? [],
    scheduledReminders: overrides.scheduledReminders ?? [],
    slipAlertEnabled: overrides.slipAlertEnabled ?? false,
    tags: overrides.tags ?? [],
    children: overrides.children ?? [],
    hasSubHabits: overrides.hasSubHabits ?? false,
    flexibleTarget: overrides.flexibleTarget ?? null,
    flexibleCompleted: overrides.flexibleCompleted ?? null,
    linkedGoals: overrides.linkedGoals ?? [],
    instances: overrides.instances ?? [],
    searchMatches: overrides.searchMatches,
  }
}

function makeChild(overrides: Partial<HabitScheduleChild> = {}): HabitScheduleChild {
  return {
    id: overrides.id ?? 'child-1',
    title: overrides.title ?? 'Child task',
    description: overrides.description ?? null,
    frequencyUnit: overrides.frequencyUnit ?? null,
    frequencyQuantity: overrides.frequencyQuantity ?? null,
    isBadHabit: overrides.isBadHabit ?? false,
    isCompleted: overrides.isCompleted ?? false,
    isGeneral: overrides.isGeneral ?? false,
    isFlexible: overrides.isFlexible ?? false,
    days: overrides.days ?? [],
    dueDate: overrides.dueDate ?? '2025-01-15',
    dueTime: overrides.dueTime ?? null,
    dueEndTime: overrides.dueEndTime ?? null,
    endDate: overrides.endDate ?? null,
    scheduledDates: overrides.scheduledDates ?? ['2025-01-15'],
    isOverdue: overrides.isOverdue ?? false,
    position: overrides.position ?? 0,
    checklistItems: overrides.checklistItems ?? [],
    tags: overrides.tags ?? [],
    children: overrides.children ?? [],
    hasSubHabits: overrides.hasSubHabits ?? false,
    isLoggedInRange: overrides.isLoggedInRange ?? false,
    instances: overrides.instances ?? [{ date: '2025-01-15', status: 'Pending', logId: null }],
    searchMatches: overrides.searchMatches ?? null,
  }
}

function makeDetail(overrides: Partial<HabitDetail> = {}): HabitDetail {
  const habit = makeHabit()
  return {
    ...habit,
    children: [],
    ...overrides,
  }
}

function seedHabitState(habits: HabitScheduleItem[], count = habits.length): void {
  mocks.state.entries = [
    { key: habitKeys.list({}), value: habits },
    { key: habitKeys.count(), value: count },
    { key: tagKeys.lists(), value: [] },
    { key: goalKeys.lists(), value: [] },
  ]
}

function getHabitList(): HabitScheduleItem[] {
  return (
    mocks.state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(habitKeys.list({})))?.value as HabitScheduleItem[]
  )
}

function seedCalendarState(date: string): ReturnType<typeof habitKeys.calendar> {
  const key = habitKeys.calendar(date, date)
  mocks.state.entries.push({
    key,
    value: {
      habits: [makeHabit({ dueDate: date, scheduledDates: [date] })],
      logs: { 'habit-1': [] },
    } satisfies CalendarMonthResponse,
  })
  return key
}

function getCalendarStatus(
  key: ReturnType<typeof habitKeys.calendar>,
  date: string,
  habitId = 'habit-1',
) {
  const calendar = mocks.queryClient.getQueryData(key) as CalendarMonthResponse
  return buildCalendarDayMap(calendar, { from: '2025-01-01', to: '2025-01-31' }, new Date('2025-01-16T09:00:00Z'))
    .get(date)?.find((entry) => entry.habitId === habitId)?.status
}

function getCount(): number {
  return (
    mocks.state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(habitKeys.count()))?.value as number
  )
}

function listInvalidationCount(): number {
  return mocks.queryClient.invalidateQueries.mock.calls.filter((call) =>
    JSON.stringify((call as unknown as [{ queryKey: readonly unknown[] }])[0].queryKey) ===
      JSON.stringify(habitKeys.lists()),
  ).length
}

type RestoreInput = string | { habitId: string; reconcileNotFound: true }

function executeRestoreMutation(
  input: RestoreInput,
  restore: MutationConfig<unknown, RestoreInput, undefined>,
): void {
  void restore.mutationFn(input).then(
    (result) => {
      restore.onSuccess?.(result, input, undefined)
      restore.onSettled?.(result, null, input, undefined)
    },
    (error: Error) => {
      restore.onError?.(error, input, undefined)
      restore.onSettled?.(undefined, error, input, undefined)
    },
  )
}

describe('mobile habit hooks', () => {
  beforeEach(() => {
    seedHabitState([makeHabit()], 1)
    mocks.state.tempIds = []
    mocks.queryClient.cancelQueries.mockReset()
    mocks.queryClient.cancelQueries.mockImplementation(async () => {})
    mocks.queryClient.invalidateQueries.mockReset()
    mocks.queryClient.invalidateQueries.mockImplementation(async () => {})
    mocks.queryClient.refetchQueries.mockReset()
    mocks.queryClient.refetchQueries.mockImplementation(async () => {})
    mocks.queryClient.isFetching.mockReset()
    mocks.queryClient.isFetching.mockReturnValue(0)
    mocks.queryClient.getQueriesData.mockClear()
    mocks.queryClient.setQueriesData.mockClear()
    mocks.queryClient.getQueryData.mockClear()
    mocks.queryClient.setQueryData.mockClear()
    mocks.useQuery.mockClear()
    mocks.useQueryClient.mockClear()
    mocks.useMutation.mockClear()
    mocks.runQueuedMutation.mockClear()
    mocks.buildQueuedMutation.mockClear()
    mocks.createQueuedAck.mockClear()
    mocks.createTempEntityId.mockClear()
    mocks.isQueuedResult.mockClear()
    mocks.queueOrExecute.mockReset()
    mocks.withQueuedMarker.mockClear()
    mocks.syncWidgetData.mockClear()
    mocks.setLastCreatedHabitId.mockClear()
    mocks.setStreakCelebration.mockClear()
    mocks.checkAllDoneCelebration.mockClear()
    mocks.useRealUIStore = false
    mocks.useRealQueryHooks = false
    mocks.invalidateHabitMutationQueries.mockClear()
    mocks.showSuccess.mockClear()
    mocks.showError.mockClear()
    mocks.showUndoToast.mockClear()
    useReviewReminderStore.getState().reset()
    mocks.restoreHabitMutate.mockClear()
    mocks.cancelQueuedDeleteForUndo.mockClear()
    useOfflineSyncStore.setState({ drops: [] })
    storage.setItem.mockClear()
  })

  it.each(['log', 'unlog', 'skip', 'delete', 'restore', 'bulk log', 'bulk skip', 'bulk delete'] as const)('invalidates the cached month retrospective after %s', async (operation) => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    mocks.useRealQueryHooks = true
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const retrospectiveKey = habitKeys.retrospective('month')
    const retrospective = { period: 'month', metrics: createMockRetrospectiveMetrics({ periodDays: 30 }),
      narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false }
    client.setQueryDefaults(retrospectiveKey, { staleTime: 5 * 60_000 })
    client.setQueryData(retrospectiveKey, retrospective)
    let runMutation!: () => Promise<unknown>
    function Probe() {
      const log = useLogHabit()
      const skip = useSkipHabit()
      const remove = useDeleteHabit()
      const restore = useRestoreHabit()
      const bulkLog = useBulkLogHabits()
      const bulkSkip = useBulkSkipHabits()
      const bulkDelete = useBulkDeleteHabits()
      runMutation = {
        log: () => log.mutateAsync({ habitId: 'habit-1', intent: 'log' }),
        unlog: () => log.mutateAsync({ habitId: 'habit-1', intent: 'unlog' }),
        skip: () => skip.mutateAsync({ habitId: 'habit-1' }),
        delete: () => remove.mutateAsync('habit-1'),
        restore: () => restore.mutateAsync('habit-1'),
        'bulk log': () => bulkLog.mutateAsync([{ habitId: 'habit-1' }]),
        'bulk skip': () => bulkSkip.mutateAsync([{ habitId: 'habit-1' }]),
        'bulk delete': () => bulkDelete.mutateAsync(['habit-1']),
      }[operation]
      return null
    }
    let renderer: { unmount: () => void } | undefined
    try {
      await TestRenderer.act(() => {
        renderer = TestRenderer.create(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)))
      })
      const logResponse = { logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 }
      const bulkResponse = { results: [{ index: 0, status: 'Success', habitId: 'habit-1', logId: 'log-1', error: null }] }
      mocks.runQueuedMutation.mockResolvedValueOnce(operation === 'bulk log' || operation === 'bulk skip'
        ? bulkResponse : operation === 'log' || operation === 'unlog' ? logResponse : undefined)
      expect(client.getQueryState(retrospectiveKey)?.isInvalidated).toBe(false)
      await TestRenderer.act(() => runMutation())
      expect(client.getQueryState(retrospectiveKey)?.isInvalidated).toBe(true)
      expect(client.getQueryData(retrospectiveKey)).toEqual(retrospective)
    } finally {
      await TestRenderer.act(() => { renderer?.unmount() })
      mocks.useRealQueryHooks = false
      vi.unstubAllGlobals()
      client.clear()
    }
  })

  it.each(['log', 'skip'] as const)('queues bulk %s with no parent settlement metadata', async (mode) => {
    const mutation = (mode === 'log' ? useBulkLogHabits : useBulkSkipHabits)() as unknown as MutationConfig<unknown, { habitId: string; date: string }[], unknown>
    const items = [{ habitId: 'parent', date: '2026-09-12' }]
    await mutation.mutationFn(items)
    expect(queuedMutations()).toEqual([expect.objectContaining({ payload: { items } })])
  })

  it.each(['log', 'skip'] as const)('persists the remaining selected ancestors with a queued parent %s batch', async (mode) => {
    const mutation = (mode === 'log' ? useBulkLogHabits : useBulkSkipHabits)() as unknown as MutationConfig<unknown, { items: { habitId: string; date: string }[]; parentPromptContinuation: { habitId: string; date: string; mode: string }[] }, unknown>
    const input = { items: [{ habitId: 'parent', date: '2026-09-12' }], parentPromptContinuation: [{ habitId: 'root', date: '2026-09-12', mode: mode === 'log' ? 'skip' : 'log' }] }
    await mutation.mutationFn(input)
    expect(queuedMutations()).toEqual([expect.objectContaining({ parentPromptContinuation: input.parentPromptContinuation, payload: { items: input.items } })])
  })

  it('gives queued toggles a durable habit and occurrence date key', async () => {
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      unknown
    >

    await mutation.mutationFn({
      habitId: 'habit-1',
      date: '2026-08-29',
      intent: 'log',
    })

    expect(queuedMutations()).toEqual([expect.objectContaining({ type: 'logHabit', dedupeKey: 'habit-toggle:habit-1:2026-08-29' })])
  })

  it('uses the pinned day for an undated queued toggle', async () => {
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      unknown
    >

    await mutation.mutationFn({ habitId: 'habit-1', intent: 'log' })

    expect(queuedMutations()).toEqual([expect.objectContaining({ dedupeKey: 'habit-toggle:habit-1:2026-09-12' })])
  })

  it('celebrates once after deleting a due habit before logging the last one', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const key = habitKeys.list({ ...filters, completeDay: true })
    const countKey = habitKeys.listTotalCount(filters)
    mocks.state.entries = [
      { key, value: [makeHabit({ id: 'deleted', dueDate: today, scheduledDates: [today] }),
        makeHabit({ id: 'last', dueDate: today, scheduledDates: [today] })] },
      { key: countKey, value: 2 },
    ]

    const deletion = useDeleteHabit() as unknown as MutationConfig<unknown, string, HabitSnapshotContext>
    const deleteContext = await deletion.onMutate?.('deleted')
    expect(mocks.queryClient.getQueryData(countKey)).toBe(1)
    const log = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, HabitSnapshotContext>
    const variables = { habitId: 'last', intent: 'log' as const }
    const logContext = await log.onMutate?.(variables)
    log.onSuccess?.({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 }, variables, logContext)
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)

    deletion.onError?.(new Error('Delete failed'), 'deleted', deleteContext)
    expect(mocks.queryClient.getQueryData(countKey)).toBe(2)
  })

  it('does not celebrate a logged habit while a recurring skip is pending', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    mocks.state.entries = [{ key, value: [
      makeHabit({ id: 'skipped', dueDate: today, scheduledDates: [today] }),
      makeHabit({ id: 'logged', dueDate: today, scheduledDates: [today] }),
    ] }]

    const skip = useSkipHabit() as unknown as MutationConfig<unknown, { habitId: string; date?: string }, unknown>
    await skip.onMutate?.({ habitId: 'skipped' })
    const log = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, HabitSnapshotContext>
    const variables = { habitId: 'logged', intent: 'log' as const }
    const context = await log.onMutate?.(variables)
    log.onSuccess?.({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 }, variables, context)

    const normalized = normalizeHabits(mocks.queryClient.getQueryData(key) as HabitScheduleItem[])
    expect(getAllDoneOnDate(normalized, buildChildrenIndex(normalized), today))
      .toEqual({ allDone: false, count: 1 })
    expect(useUIStore.getState().activeCelebration).toBeNull()
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    mocks.useRealUIStore = false
  })

  it.each(['online', 'queued'] as const)('celebrates after a %s settled skip from cached Today lists', async (settlement) => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const completeKey = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    const ordinaryKey = habitKeys.list({ dateFrom: today, dateTo: today })
    const items = [
      makeHabit({ id: 'skipped', dueDate: today, scheduledDates: [today] }),
      makeHabit({ id: 'last', dueDate: today, scheduledDates: [today] }),
    ]
    mocks.state.entries = [{ key: completeKey, value: items }, { key: ordinaryKey, value: items }]
    const skip = useSkipHabit() as unknown as MutationConfig<unknown, { habitId: string; date?: string }, HabitSnapshotContext>
    const skipVariables = { habitId: 'skipped' }
    const skipContext = await skip.onMutate?.(skipVariables)
    const result = settlement === 'queued' ? { queued: true, queuedMutationId: 'mutation-1' } : undefined
    skip.onSettled?.(result, null, skipVariables, skipContext)
    expect((mocks.queryClient.getQueryData(completeKey) as HabitScheduleItem[])[0]).not.toHaveProperty('__optimisticSkip')
    expect((mocks.queryClient.getQueryData(ordinaryKey) as HabitScheduleItem[])[0]).not.toHaveProperty('__optimisticSkip')

    const log = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, HabitSnapshotContext>
    const logVariables = { habitId: 'last', intent: 'log' as const }
    const logContext = await log.onMutate?.(logVariables)
    log.onSuccess?.({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 }, logVariables, logContext)

    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    mocks.useRealUIStore = false
  })

  it('keeps a failed skip open before the final log', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    mocks.state.entries = [{ key, value: [
      makeHabit({ id: 'skipped', dueDate: today, scheduledDates: [today] }),
      makeHabit({ id: 'last', dueDate: today, scheduledDates: [today] }),
    ] }]
    const skip = useSkipHabit() as unknown as MutationConfig<unknown, { habitId: string; date?: string }, HabitSnapshotContext>
    const skipVariables = { habitId: 'skipped' }
    const skipContext = await skip.onMutate?.(skipVariables)
    skip.onError?.(new Error('Skip failed'), skipVariables, skipContext)
    skip.onSettled?.(undefined, new Error('Skip failed'), skipVariables, skipContext)
    expect((mocks.queryClient.getQueryData(key) as HabitScheduleItem[])[0]).not.toHaveProperty('__optimisticSkip')

    const log = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, HabitSnapshotContext>
    const logVariables = { habitId: 'last', intent: 'log' as const }
    const logContext = await log.onMutate?.(logVariables)
    log.onSuccess?.({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 }, logVariables, logContext)

    expect(useUIStore.getState().activeCelebration).toBeNull()
    mocks.useRealUIStore = false
  })

  it('keeps a newly duplicated due habit in the complete list until its log', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const key = habitKeys.list({ ...filters, completeDay: true })
    const countKey = habitKeys.listTotalCount(filters)
    mocks.state.entries = [
      { key, value: [makeHabit({ id: 'original', dueDate: today, scheduledDates: [today], isLoggedInRange: true })] },
      { key: countKey, value: 1 },
    ]
    mocks.state.tempIds = ['new-due-habit']
    const duplicate = useDuplicateHabit() as unknown as MutationConfig<unknown, string, HabitSnapshotContext>
    await duplicate.onMutate?.('original')
    expect(mocks.queryClient.getQueryData(countKey)).toBe(2)
    const log = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, HabitSnapshotContext>
    const variables = { habitId: 'new-due-habit', intent: 'log' as const }
    const context = await log.onMutate?.(variables)
    log.onSuccess?.({ logId: 'log-new', isFirstCompletionToday: false, currentStreak: 1 }, variables, context)
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('rechecks an incomplete Today list after its refetch settles', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const key = habitKeys.list({ ...filters, completeDay: true })
    const countKey = habitKeys.listTotalCount(filters)
    mocks.state.entries = [
      { key, value: [makeHabit({ id: 'last', dueDate: today, scheduledDates: [today] })] },
      { key: countKey, value: 2 },
    ]
    mocks.queryClient.refetchQueries.mockImplementation((filters) => {
      if (JSON.stringify(filters?.queryKey) === JSON.stringify(habitKeys.lists())) {
        mocks.queryClient.setQueryData(countKey, 1)
      }
      return Promise.resolve()
    })
    const log = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, HabitSnapshotContext>
    const variables = { habitId: 'last', intent: 'log' as const }
    const context = await log.onMutate?.(variables)
    log.onSuccess?.({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 }, variables, context)
    log.onSettled?.({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 }, null, variables, context)
    await vi.waitFor(() => expect(useUIStore.getState().activeCelebration).not.toBeNull())
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('celebrates once after creating and logging a due habit before the create refetch settles', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const key = habitKeys.list({ ...filters, completeDay: true })
    const countKey = habitKeys.listTotalCount(filters)
    mocks.state.entries = [
      { key, value: [makeHabit({ id: 'original', dueDate: today, scheduledDates: [today], isLoggedInRange: true })] },
      { key: countKey, value: 1 },
    ]
    const create = useCreateHabit() as unknown as MutationConfig<{ id: string }, CreateHabitRequest, unknown>
    const request = { title: 'Created', dueDate: today }
    const createContext = await create.onMutate?.(request)
    create.onSuccess?.({ id: 'created' }, request, createContext)
    create.onSettled?.({ id: 'created' }, null, request, createContext)

    mocks.queryClient.isFetching.mockReturnValueOnce(1).mockReturnValue(0)
    mocks.queryClient.refetchQueries.mockImplementation((queryFilters) => {
      if (JSON.stringify(queryFilters?.queryKey) === JSON.stringify(habitKeys.lists())) {
        mocks.queryClient.setQueryData(key, [
          makeHabit({ id: 'original', dueDate: today, scheduledDates: [today], isLoggedInRange: true }),
          makeHabit({ id: 'created', dueDate: today, scheduledDates: [today], isLoggedInRange: true }),
        ])
        mocks.queryClient.setQueryData(countKey, 2)
      }
      return Promise.resolve()
    })
    const log = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, HabitSnapshotContext>
    const variables = { habitId: 'created', intent: 'log' as const }
    const context = await log.onMutate?.(variables)
    log.onSuccess?.({ logId: 'log-created', isFirstCompletionToday: false, currentStreak: 1 }, variables, context)
    log.onSettled?.({ logId: 'log-created', isFirstCompletionToday: false, currentStreak: 1 }, null, variables, context)
    await vi.waitFor(() => expect(useUIStore.getState().activeCelebration).not.toBeNull())
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('celebrates after the first flexible log before the weekly target is met', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    mocks.state.entries = [{ key, value: [makeHabit({ id: 'flexible', dueDate: today,
      scheduledDates: [today], isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0 })] }]
    const mutation = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, HabitSnapshotContext>
    const variables = { habitId: 'flexible', intent: 'log' as const }
    expect(useUIStore.getState().activeCelebration).toBeNull()
    const context = await mutation.onMutate?.(variables)
    mutation.onSuccess?.({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 }, variables, context)
    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done')
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    mocks.useRealUIStore = false
  })

  it.each([
    ['log', false],
    ['unlog', true],
  ] as const)('keeps mounted dated detail state optimistic after a queued %s', async (intent, initiallyLogged) => {
    const date = '2025-01-15'
    const initialLog: HabitLog = {
      id: 'server-log-1',
      date,
      value: 1,
      createdAtUtc: '2025-01-15T09:30:00Z',
    }
    const datedHabit = makeHabit({
      dueDate: date,
      scheduledDates: [date],
      isCompleted: initiallyLogged,
      isLoggedInRange: initiallyLogged,
      instances: [{
        date,
        status: initiallyLogged ? 'Completed' : 'Pending',
        logId: initiallyLogged ? initialLog.id : null,
      }],
    })
    const undatedHabit = makeHabit({ ...datedHabit })
    const otherDateHabit = makeHabit({ ...datedHabit })
    mocks.state.entries = [
      { key: habitKeys.list({}), value: [undatedHabit] },
      {
        key: habitKeys.list({ dateFrom: date, dateTo: date }),
        value: [datedHabit],
      },
      {
        key: habitKeys.list({ dateFrom: '2025-01-16', dateTo: '2025-01-16' }),
        value: [otherDateHabit],
      },
      { key: habitKeys.logs('habit-1'), value: initiallyLogged ? [initialLog] : [] },
      { key: habitKeys.count(), value: 1 },
      { key: tagKeys.lists(), value: [] },
      { key: goalKeys.lists(), value: [] },
    ]

    const mutation = useLogHabit() as unknown as MutationConfig<
      { queued: true; queuedMutationId: string },
      LogHabitVariables,
      LogHabitSnapshotContext
    >
    const variables = { habitId: 'habit-1', date, intent }

    const context = await mutation.onMutate?.(variables)
    const response = await mutation.mutationFn(variables)
    mutation.onSuccess?.(response, variables, context)
    mutation.onSettled?.(response, null, variables, context)

    expect(response).toEqual({ queued: true, queuedMutationId: 'mutation-1' })
    const logs = mocks.queryClient.getQueryData(habitKeys.logs('habit-1')) as HabitLog[]
    const completed = intent === 'log'
    expect(isHabitCompletedOnDate(datedHabit, logs, date, 1)).toBe(completed)
    expect(buildHabitHistoryMonth(
      datedHabit,
      logs,
      new Date(2025, 0, 15),
      new Date(2025, 0, 31),
      0,
    ).find((day) => day.dateStr === date)).toMatchObject({
      outcome: completed ? 'full' : 'none',
      loggedAt: completed ? expect.any(String) : null,
    })

    const selectedDateList = mocks.queryClient.getQueryData(
      habitKeys.list({ dateFrom: date, dateTo: date }),
    ) as HabitScheduleItem[]
    expect(selectedDateList[0]).toMatchObject({
      isCompleted: completed,
      isLoggedInRange: completed,
      instances: [{
        date,
        status: completed ? 'Completed' : 'Pending',
        logId: completed ? `optimistic-log:habit-1:${date}` : null,
      }],
    })
    expect(mocks.queryClient.getQueryData(habitKeys.list({}))).toEqual([undatedHabit])
    expect(mocks.queryClient.getQueryData(
      habitKeys.list({ dateFrom: '2025-01-16', dateTo: '2025-01-16' }),
    )).toEqual([otherDateHabit])
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledOnce()
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.calendarPrefix(),
      refetchType: 'none',
    })
  })

  it('restores every cache patched by a failed dated log mutation', async () => {
    const date = '2025-01-15'
    const initialLog: HabitLog = {
      id: 'server-log-1',
      date,
      value: 1,
      createdAtUtc: '2025-01-15T09:30:00Z',
    }
    const completedHabit = makeHabit({
      dueDate: date,
      scheduledDates: [date],
      isCompleted: true,
      isLoggedInRange: true,
      instances: [{ date, status: 'Completed', logId: initialLog.id }],
    })
    mocks.state.entries = [
      { key: habitKeys.list({}), value: [completedHabit] },
      {
        key: habitKeys.list({ dateFrom: date, dateTo: date }),
        value: [completedHabit],
      },
      {
        key: habitKeys.list({ dateFrom: '2025-01-01', dateTo: '2025-01-31' }),
        value: [completedHabit],
      },
      { key: habitKeys.logs('habit-1'), value: [initialLog] },
    ]
    const before = structuredClone(mocks.state.entries)
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      LogHabitSnapshotContext
    >
    const variables = { habitId: 'habit-1', date, intent: 'unlog' as const }

    const context = await mutation.onMutate?.(variables)
    expect(mocks.queryClient.getQueryData(habitKeys.logs('habit-1'))).toEqual([])
    expect(mocks.queryClient.getQueryData(
      habitKeys.list({ dateFrom: date, dateTo: date }),
    )).toEqual([expect.objectContaining({ isCompleted: false, isLoggedInRange: false })])
    expect(mocks.queryClient.getQueryData(
      habitKeys.list({ dateFrom: '2025-01-01', dateTo: '2025-01-31' }),
    )).toEqual([expect.objectContaining({ isCompleted: false, isLoggedInRange: false })])

    mutation.onError?.(new Error('request failed'), variables, context)

    expect(mocks.state.entries).toEqual(before)
  })

  it('applies one dated log intent to every overlapping calendar cache', async () => {
    const date = '2025-01-15'
    const dayKey = habitKeys.calendar(date, date)
    const monthKey = habitKeys.calendar('2025-01-01', '2025-01-31')
    const habit = makeHabit({ dueDate: date, scheduledDates: [date] })
    const activeLog: HabitLog = {
      id: 'server-log-1',
      date,
      value: 1,
      createdAtUtc: '2025-01-15T09:30:00Z',
    }
    mocks.state.entries = [
      {
        key: dayKey,
        value: { habits: [habit], logs: { 'habit-1': [] } } satisfies CalendarMonthResponse,
      },
      {
        key: monthKey,
        value: { habits: [habit], logs: { 'habit-1': [activeLog] } } satisfies CalendarMonthResponse,
      },
      { key: habitKeys.logs('habit-1'), value: [activeLog] },
    ]
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      LogHabitSnapshotContext
    >

    await mutation.onMutate?.({ habitId: 'habit-1', date, intent: 'log' })

    expect(getCalendarStatus(dayKey, date)).toBe('completed')
    expect(getCalendarStatus(monthKey, date)).toBe('completed')
    expect(mocks.queryClient.getQueryData(habitKeys.logs('habit-1'))).toEqual([activeLog])
  })

  it('keeps queued mutation B optimistic when mutation A fails later', async () => {
    const date = '2025-01-15'
    const calendarKey = habitKeys.calendar(date, date)
    const listKey = habitKeys.list({ dateFrom: date, dateTo: date })
    const habitA = makeHabit({
      id: 'habit-1',
      dueDate: date,
      scheduledDates: [date],
      instances: [{ date, status: 'Pending', logId: null }],
    })
    const habitB = makeHabit({
      id: 'habit-2',
      dueDate: date,
      scheduledDates: [date],
      instances: [{ date, status: 'Pending', logId: null }],
    })
    mocks.state.entries = [
      { key: listKey, value: [habitA, habitB] },
      {
        key: calendarKey,
        value: {
          habits: [habitA, habitB],
          logs: { 'habit-1': [], 'habit-2': [] },
        } satisfies CalendarMonthResponse,
      },
      { key: habitKeys.logs('habit-1'), value: [] },
      { key: habitKeys.logs('habit-2'), value: [] },
    ]
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      LogHabitSnapshotContext
    >
    const mutationA = { habitId: 'habit-1', date, intent: 'log' as const }
    const mutationB = { habitId: 'habit-2', date, intent: 'log' as const }

    const contextA = await mutation.onMutate?.(mutationA)
    await mutation.onMutate?.(mutationB)
    const queuedMutationB = await mutation.mutationFn(mutationB)
    expect(getCalendarStatus(calendarKey, date, 'habit-1')).toBe('completed')
    expect(getCalendarStatus(calendarKey, date, 'habit-2')).toBe('completed')
    expect(queuedMutationB).toEqual({
      queued: true,
      queuedMutationId: 'mutation-1',
    })

    mutation.onError?.(new Error('Mutation A failed'), mutationA, contextA)

    expect(getCalendarStatus(calendarKey, date, 'habit-1')).toBe('missed')
    expect(getCalendarStatus(calendarKey, date, 'habit-2')).toBe('completed')
    expect(mocks.queryClient.getQueryData(listKey)).toEqual([
      expect.objectContaining({ id: 'habit-1', isCompleted: false }),
      expect.objectContaining({ id: 'habit-2', isCompleted: true }),
    ])
  })

  it('tracks every confirmed bulk completion and no requested item before confirmation', async () => {
    seedHabitState(
      [
        makeHabit({ id: 'habit-1', isCompleted: false }),
        makeHabit({ id: 'habit-2', isCompleted: false }),
      ],
      2,
    )
    mocks.runQueuedMutation.mockResolvedValueOnce({
      results: [
        { index: 0, status: 'Success', habitId: 'habit-1', logId: 'log-1', error: null },
        { index: 1, status: 'Success', habitId: 'habit-2', logId: 'log-2', error: null },
      ],
    })

    const mutation = useBulkLogHabits() as unknown as MutationConfig<
      BulkLogOutcome,
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const variables = [{ habitId: 'habit-1' }, { habitId: 'habit-2' }]

    const context = await mutation.onMutate?.(variables)
    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 0,
      activeDays: [],
    })

    const response = await mutation.mutationFn(variables)
    mutation.onSuccess?.(response, variables, context)

    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 2,
      activeDays: [expect.any(String)],
    })
  })

  it('tracks an incomplete habit when its log is durably queued', () => {
    seedHabitState([makeHabit({ id: 'habit-1', isCompleted: false })], 1)

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >

    const variables = {
      habitId: 'habit-1',
      date: '2026-08-28',
      intent: 'log' as const,
    }
    void mutation.onMutate?.(variables)

    expect(useReviewReminderStore.getState().completionCount).toBe(0)

    mutation.onSuccess?.(
      { queued: true, queuedMutationId: 'mutation-1' },
      variables,
      undefined,
    )
    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 1,
      activeDays: ['2026-08-28'],
    })
  })

  it('does not count a retained acknowledgement and counts a later confirmed log', () => {
    seedHabitState([makeHabit({ id: 'habit-1', isCompleted: false })], 1)

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >
    const variables = {
      habitId: 'habit-1',
      date: '2026-08-28',
      intent: 'log' as const,
    }

    mutation.onSuccess?.(
      { queued: true, queuedMutationId: 'mutation-1' },
      variables,
      undefined,
    )
    mutation.onSuccess?.(
      { queued: true, queuedMutationId: 'mutation-1', retained: true },
      variables,
      undefined,
    )

    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 1,
      activeDays: ['2026-08-28'],
    })

    mutation.onSuccess?.(
      { logId: 'log-2', isFirstCompletionToday: false, currentStreak: 1 },
      variables,
      undefined,
    )

    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 2,
      activeDays: ['2026-08-28'],
    })
  })

  it('does not track a completed habit when its unlog is durably queued', () => {
    seedHabitState([makeHabit({ id: 'habit-1', isCompleted: true })], 1)

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >
    const variables = { habitId: 'habit-1', intent: 'unlog' as const }

    void mutation.onMutate?.(variables)
    mutation.onSuccess?.(
      { queued: true, queuedMutationId: 'mutation-1' },
      variables,
      undefined,
    )

    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 0,
      activeDays: [],
    })
  })

  it('tracks a confirmed online log exactly once', () => {
    seedHabitState([makeHabit({ id: 'habit-1', isCompleted: false })], 1)

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >
    const variables = {
      habitId: 'habit-1',
      date: '2026-08-29',
      intent: 'log' as const,
    }

    void mutation.onMutate?.(variables)
    expect(useReviewReminderStore.getState().completionCount).toBe(0)

    mutation.onSuccess?.(
      { logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 },
      variables,
      undefined,
    )
    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 1,
      activeDays: ['2026-08-29'],
    })
  })

  it('does not track a confirmed online unlog', () => {
    seedHabitState([makeHabit({ id: 'habit-1', isCompleted: true })], 1)

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >
    const variables = {
      habitId: 'habit-1',
      date: '2026-08-29',
      intent: 'unlog' as const,
    }

    void mutation.onMutate?.(variables)
    mutation.onSuccess?.(
      { logId: 'log-1', isFirstCompletionToday: false, currentStreak: 0 },
      variables,
      undefined,
    )

    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 0,
      activeDays: [],
    })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('optimistically completes before query cancellation resolves', () => {
    seedHabitState([makeHabit({ id: 'habit-1', isCompleted: false })], 1)

    let resolveCancel: (() => void) | undefined
    const cancelPromise = new Promise<void>((resolve) => {
      resolveCancel = resolve
    })
    mocks.queryClient.cancelQueries.mockImplementation(() => cancelPromise)

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >

    void mutation.onMutate?.({ habitId: 'habit-1', intent: 'log' })

    expect(getHabitList()[0]?.isCompleted).toBe(true)

    resolveCancel?.()
  })

  it('rolls back a rejected habit log and shows the mapped error once', async () => {
    seedHabitState([makeHabit({ id: 'habit-1', isCompleted: false })])
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown, LogHabitVariables, HabitSnapshotContext
    >
    const variables = { habitId: 'habit-1', intent: 'log' as const }
    const before = getHabitList()
    const context = await mutation.onMutate?.(variables)
    expect(getHabitList()[0]?.isCompleted).toBe(true)

    mutation.onError?.(createApiClientError(400, {
      error: 'Not scheduled on date', errorCode: 'NOT_SCHEDULED_ON_DATE',
    }, 'Request failed: 400'), variables, context)

    expect(getHabitList()).toEqual(before)
    expect(getModalError(useAppToastStore.getState())?.toast).toMatchObject({ message: enMessages.errors.api.habitNotScheduled, actionLabel: 'common.dismiss' })
  })

  it('shows the generic mapped error once for a network failure', () => {
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown, { habitId: string }, HabitSnapshotContext
    >

    mutation.onError?.(new Error('Network failed'), { habitId: 'habit-1' }, undefined)

    expect(getModalError(useAppToastStore.getState())?.toast).toMatchObject({ message: 'habits.detail.logError', actionLabel: 'common.dismiss' })
  })

  it('shows no error toast after a successful habit log', () => {
    const mutation = useLogHabit() as unknown as MutationConfig<
      LogHabitResponse, { habitId: string }, HabitSnapshotContext
    >

    mutation.onSuccess?.({
      logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1,
    }, { habitId: 'habit-1' }, undefined)

    expect(getModalError(useAppToastStore.getState())).toBeUndefined()
  })

  it('optimistically postpones one-time child skips instead of completing them', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-01-15T09:00:00Z'))
    seedHabitState([
      makeHabit({
        id: 'parent-1',
        hasSubHabits: true,
        children: [makeChild({ id: 'child-1', frequencyUnit: null })],
      }),
    ], 1)

    const mutation = useSkipHabit() as unknown as MutationConfig<
      unknown,
      { habitId: string; date?: string },
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >

    await mutation.onMutate?.({ habitId: 'child-1' })

    expect(getHabitList()[0]?.children[0]).toMatchObject({
      isCompleted: false,
      dueDate: '2025-01-16',
      scheduledDates: ['2025-01-16'],
      isOverdue: false,
      instances: [{ date: '2025-01-16', status: 'Pending', logId: null }],
    })

    vi.useRealTimers()
  })

  it('queues an optimistic habit create offline and leaves count server-owned', async () => {
    mocks.state.entries = [
      { key: habitKeys.list({}), value: [makeHabit()] },
      {
        key: habitKeys.list({ dateFrom: '2025-01-01', dateTo: '2025-01-01' }),
        value: [makeHabit({ id: 'habit-today-1', dueDate: '2025-01-01', scheduledDates: ['2025-01-01'] })],
      },
      { key: habitKeys.count(), value: 2 },
      { key: tagKeys.lists(), value: [] },
      { key: goalKeys.lists(), value: [] },
    ]

    const mutation = useCreateHabit() as unknown as MutationConfig<
      { id: string; queued: true; queuedMutationId: string },
      CreateHabitRequest & { __offlineTempId?: string },
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[]; tempId: string }
    >
    const request: CreateHabitRequest & { __offlineTempId?: string } = {
      title: 'Workout',
      frequencyUnit: 'Day',
      dueDate: '2025-01-01',
    }
    mocks.state.tempIds = ['offline-habit-1']

    const context = await mutation.onMutate?.(request)
    const result = await mutation.mutationFn(request)
    mutation.onSuccess?.(result, request, context)
    mutation.onSettled?.(result, null, request, context)

    const list = mocks.state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(habitKeys.list({})))?.value as HabitScheduleItem[]
    const todayList = mocks.state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(habitKeys.list({
      dateFrom: '2025-01-01',
      dateTo: '2025-01-01',
    })))?.value as HabitScheduleItem[]
    const count = mocks.state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(habitKeys.count()))?.value as number
    const optimisticHabit = list.find((habit) => habit.id === 'offline-habit-1')

    expect(request.__offlineTempId).toBe('offline-habit-1')
    expect(list.map((habit) => habit.id)).toEqual(['habit-1', 'offline-habit-1'])
    expect(todayList.map((habit) => habit.id)).toEqual(['habit-today-1', 'offline-habit-1'])
    expect(optimisticHabit).toMatchObject({
      dueDate: '2025-01-01',
      scheduledDates: ['2025-01-01'],
      instances: [{ date: '2025-01-01', status: 'Pending', logId: null }],
    })
    expect(count).toBe(2)
    expect(useUIStore.getState().lastCreatedHabitId).toBe('offline-habit-1'); expect(listInvalidationCount()).toBe(0); expect(queuedMutations()).toEqual([expect.objectContaining({ type: 'createHabit', clientEntityId: 'offline-habit-1' })])
  })

  it('keeps the onboarding timezone dependency out of the habit request payload', async () => {
    const mutation = useCreateHabit() as unknown as MutationConfig<
      { id: string }, CreateHabitRequest & { __offlineDependsOn?: string[] }, unknown
    >

    await mutation.mutationFn({
      title: 'Walk', __offlineDependsOn: ['offline-account-timezone:timezone-1'],
    })

    expect(queuedMutations()).toEqual([expect.objectContaining({ dependsOn: ['offline-account-timezone:timezone-1'], payload: { title: 'Walk' } })])
  })

  it('rejects an overlong create description before queuing or sending', async () => {
    const mutation = useCreateHabit() as unknown as MutationConfig<
      { id: string },
      CreateHabitRequest,
      unknown
    >
    await expect(mutation.mutationFn({ title: 'Test', description: 'x'.repeat(10001) }))
      .rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' })
    expect(queuedMutations()).toEqual([])
  })

  it('preserves intervalWeeks in queued create and update requests', async () => {
    const create = useCreateHabit() as unknown as MutationConfig<unknown, CreateHabitRequest, unknown>
    const update = useUpdateHabit() as unknown as MutationConfig<unknown, { habitId: string; data: { title: string; isBadHabit: boolean; intervalWeeks: number } }, unknown>
    await create.mutationFn({ title: 'Test', intervalWeeks: 2 })
    await update.mutationFn({ habitId: 'habit-1', data: { title: 'Test', isBadHabit: false, intervalWeeks: 2 } })
    expect(queuedMutations().map((item) => item.payload)).toEqual([expect.objectContaining({ intervalWeeks: 2 }), expect.objectContaining({ intervalWeeks: 2 })])
  })

  it('keeps an offline parent reference in one update with its existing dependency list', async () => {
    const mutation = useUpdateHabit() as unknown as MutationConfig<unknown, { habitId: string; data: UpdateHabitRequest; dependsOn: string[] }, unknown>
    const request = { title: 'Read', isBadHabit: false, parentId: 'offline-habit-parent', checklistItems: [{ text: 'Same', isChecked: true }, { text: 'Same', isChecked: false }], goalIds: [], tagIds: [] }
    await mutation.mutationFn({ habitId: 'offline-habit-source', data: request, dependsOn: ['offline-habit-source'] })
    expect(queuedMutations()).toEqual([expect.objectContaining({ type: 'updateHabit', endpoint: API.habits.update('offline-habit-source'), method: 'PUT', payload: request, dependsOn: ['offline-habit-source', 'offline-habit-parent'] })])
  })

  it('rejects an overlong update description before queuing or sending', async () => {
    const mutation = useUpdateHabit() as unknown as MutationConfig<
      void,
      { habitId: string; data: { title: string; description: string; isBadHabit: boolean } },
      unknown
    >
    await expect(mutation.mutationFn({
      habitId: 'habit-1',
      data: { title: 'Test', description: 'x'.repeat(10001), isBadHabit: false },
    })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' })
    expect(queuedMutations()).toEqual([])
  })

  it('falls back to today for optimistic offline creates when the payload dueDate is an empty string', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-02-14T09:00:00Z'))

    try {
      const mutation = useCreateHabit() as unknown as MutationConfig<
        { id: string; queued: true; queuedMutationId: string },
        CreateHabitRequest & { __offlineTempId?: string },
        { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[]; tempId: string }
      >
      const request: CreateHabitRequest & { __offlineTempId?: string } = {
        title: 'Offline workout',
        frequencyUnit: 'Day',
        dueDate: '',
      }
      mocks.state.tempIds = ['offline-habit-2']

      const context = await mutation.onMutate?.(request)
      const result = await mutation.mutationFn(request)
      mutation.onSettled?.(result, null, request, context)

      const list = getHabitList()
      const optimisticHabit = list.find((habit) => habit.id === 'offline-habit-2')

      expect(optimisticHabit).toMatchObject({
        dueDate: '2025-02-14',
        scheduledDates: ['2025-02-14'],
        instances: [{ date: '2025-02-14', status: 'Pending', logId: null }],
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('queues a sub-habit under an offline parent with a dependency and optimistic child row', async () => {
    seedHabitState([
      makeHabit({ id: 'offline-parent-1', title: 'Parent', children: [], hasSubHabits: false }),
    ], 1)
    mocks.queryClient.setQueryData(
      habitKeys.detail('offline-parent-1'),
      makeDetail({ id: 'offline-parent-1', title: 'Parent' }),
    )

    const mutation = useCreateSubHabit() as unknown as MutationConfig<
      { queued: true; queuedMutationId: string },
      {
        parentId: string
        data: { title: string; dueDate?: string }
        __offlineTempId?: string
      },
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >
    mocks.state.tempIds = ['offline-habit-child-1']

    const variables: {
      parentId: string
      data: { title: string; dueDate?: string }
      __offlineTempId?: string
    } = {
      parentId: 'offline-parent-1',
      data: { title: 'Warmup' },
    }

    const context = await mutation.onMutate?.(variables)
    const result = await mutation.mutationFn(variables)
    mutation.onSettled?.(result, null, variables, context)

    const list = mocks.state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(habitKeys.list({})))?.value as HabitScheduleItem[]
    const parent = list[0]

    expect(variables.__offlineTempId).toBe('offline-habit-child-1')
    expect(parent?.hasSubHabits).toBe(true)
    expect(parent?.children[0]?.id).toBe('offline-habit-child-1')
    expect(parent?.children[0]).toMatchObject({
      dueDate: '2025-01-01',
      instances: [{ date: '2025-01-01', status: 'Pending', logId: null }],
    })
    expect(
      (mocks.queryClient.getQueryData(habitKeys.detail('offline-parent-1')) as HabitDetail)
        .children[0],
    ).toMatchObject({ id: 'offline-habit-child-1', title: 'Warmup' })
    expect(queuedMutations()).toEqual([expect.objectContaining({ type: 'createSubHabit', targetEntityId: 'offline-parent-1', clientEntityId: 'offline-habit-child-1', dependsOn: ['offline-parent-1'] })]); expect(listInvalidationCount()).toBe(0)
  })

  it('restores checklist state after an optimistic update fails', async () => {
    const originalItems: ChecklistItem[] = [{ text: 'Step 1', isChecked: false }]
    seedHabitState([
      makeHabit({ id: 'habit-1', checklistItems: originalItems }),
    ], 1)

    const mutation = useUpdateChecklist() as unknown as MutationConfig<
      { queued: true; queuedMutationId: string },
      { habitId: string; items: ChecklistItem[] },
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >

    const variables = {
      habitId: 'habit-1',
      items: [{ text: 'Step 1', isChecked: true }],
    }

    const context = await mutation.onMutate?.(variables)
    let list = mocks.state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(habitKeys.list({})))?.value as HabitScheduleItem[]
    expect(list[0]?.checklistItems).toEqual(variables.items)

    mutation.onError?.(new Error('Checklist failed'), variables, context)

    list = mocks.state.entries.find((entry) => JSON.stringify(entry.key) === JSON.stringify(habitKeys.list({})))?.value as HabitScheduleItem[]
    expect(list[0]?.checklistItems).toEqual(originalItems)
  })

  it('optimistically updates the detail and fullDetail caches when present', async () => {
    const originalItems: ChecklistItem[] = [{ text: 'Step 1', isChecked: false }]
    const newItems: ChecklistItem[] = [{ text: 'Step 1', isChecked: true }]
    seedHabitState([
      makeHabit({ id: 'habit-1', checklistItems: originalItems }),
    ], 1)

    mocks.queryClient.setQueryData(habitKeys.detail('habit-1'), {
      id: 'habit-1',
      title: 'Test',
      checklistItems: originalItems,
    })
    mocks.queryClient.setQueryData(habitKeys.fullDetail('habit-1'), {
      habit: {
        id: 'habit-1',
        title: 'Test',
        checklistItems: originalItems,
      },
      metrics: null,
      logs: [],
    })

    const mutation = useUpdateChecklist() as unknown as MutationConfig<
      { queued: true; queuedMutationId: string },
      { habitId: string; items: ChecklistItem[] },
      {
        previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[]
        previousDetail: { checklistItems: ChecklistItem[] } | undefined
        previousFullDetail: { habit: { checklistItems: ChecklistItem[] } } | undefined
      }
    >

    const variables = { habitId: 'habit-1', items: newItems }
    const context = await mutation.onMutate?.(variables)

    const detail = mocks.queryClient.getQueryData(habitKeys.detail('habit-1')) as {
      checklistItems: ChecklistItem[]
    } | undefined
    const full = mocks.queryClient.getQueryData(habitKeys.fullDetail('habit-1')) as {
      habit: { checklistItems: ChecklistItem[] }
    } | undefined
    expect(detail?.checklistItems).toEqual(newItems)
    expect(full?.habit.checklistItems).toEqual(newItems)
    expect(context?.previousDetail?.checklistItems).toEqual(originalItems)
    expect(context?.previousFullDetail?.habit.checklistItems).toEqual(originalItems)

    mutation.onError?.(new Error('boom'), variables, context)
    const detailAfter = mocks.queryClient.getQueryData(habitKeys.detail('habit-1')) as {
      checklistItems: ChecklistItem[]
    }
    const fullAfter = mocks.queryClient.getQueryData(habitKeys.fullDetail('habit-1')) as {
      habit: { checklistItems: ChecklistItem[] }
    }
    expect(detailAfter.checklistItems).toEqual(originalItems)
    expect(fullAfter.habit.checklistItems).toEqual(originalItems)
  })

  it('cancels both detail queries before optimistically editing a habit', async () => {
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)
    const mutation = useUpdateHabit() as unknown as MutationConfig<
      unknown, { habitId: string; data: UpdateHabitRequest }, unknown
    >
    await mutation.onMutate?.({ habitId: 'habit-1', data: { title: 'Habit', isBadHabit: false, dueTime: '10:15' } })
    expect(mocks.queryClient.cancelQueries).toHaveBeenCalledWith({ queryKey: habitKeys.details() })
    expect(mocks.queryClient.cancelQueries).toHaveBeenCalledWith({ queryKey: habitKeys.fullDetail('habit-1') })
  })

  it.each([false, true])('keeps B saved and refetched when A fails, embedded child=%s', async (embedded) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    mocks.useRealQueryHooks = true
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const original = makeEnrichedHabitDetail()
    const target = embedded ? original.children[0]! : original
    const key = habitKeys.detail(original.id)
    const otherKey = habitKeys.detail('habit-b')
    const other = { ...makeEnrichedHabitDetail(), id: 'habit-b', title: 'Original B', children: [] }
    const saved = { ...other, title: 'Saved B from server' }
    client.setQueryData(key, original)
    client.setQueryData(otherKey, other)
    const refetch = vi.fn(() => Promise.resolve(saved))
    const observer = new QueryObserver(client, { queryKey: otherKey, queryFn: refetch, staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})
    let rejectFirst!: (error: Error) => void
    mocks.runQueuedMutation.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectFirst = reject }))
    mocks.runQueuedMutation.mockResolvedValueOnce(undefined)
    let first!: ReturnType<typeof useUpdateHabit>
    let second!: ReturnType<typeof useUpdateHabit>
    function Probe() {
      first = useUpdateHabit()
      second = useUpdateHabit()
      return null
    }
    let renderer: { unmount: () => void } | undefined
    try {
      await TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(QueryClientProvider, { client }, React.createElement(Probe))) })
      await TestRenderer.act(async () => {
        first.mutate({ habitId: target.id, data: { title: 'Pending A', isBadHabit: false } })
        await Promise.resolve()
      })
      expect(rejectFirst).toBeTypeOf('function')
      const optimistic = client.getQueryData<HabitDetail>(key)!
      expect(embedded ? optimistic.children[0]!.title : optimistic.title).toBe('Pending A')
      await TestRenderer.act(() => second.mutateAsync({ habitId: other.id, data: { title: 'Saving B', isBadHabit: false } }))
      expect(client.getQueryData(otherKey)).toEqual(saved)
      expect(refetch).toHaveBeenCalledOnce()
      await TestRenderer.act(() => { rejectFirst(new Error('A failed')) }); await vi.waitFor(async () => { await TestRenderer.act(async () => {}); expect(first.isError).toBe(true) })
      expect(client.getQueryData(otherKey)).toEqual(saved)
      expect(client.getQueryData(key)).toEqual(original)
    } finally {
      await TestRenderer.act(() => { renderer?.unmount() })
      unsubscribe()
      mocks.useRealQueryHooks = false
      vi.unstubAllGlobals()
      client.clear()
    }
  })

  it.each([false, true])('updates checked and enriched detail fields before rejection, embedded child=%s', async (embedded) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const { useQuery: useRealQuery } = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')
    mocks.useRealQueryHooks = true
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const detail = makeEnrichedHabitDetail()
    const target = embedded ? detail.children[0]! : detail
    const key = habitKeys.detail(detail.id)
    client.setQueryData(key, detail)
    let rejectWrite!: (error: Error) => void
    mocks.runQueuedMutation.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectWrite = reject }))
    function Probe() {
      const { data: current } = useRealQuery<HabitDetail>({ queryKey: key, queryFn: () => Promise.resolve(detail), enabled: false })
      const mutation = useUpdateHabit()
      const habit = embedded ? current!.children[0]! : current!
      return React.createElement(Switch, { label: 'Slip alert', checked: habit.slipAlertEnabled ?? false, onChange: () => mutation.mutate({ habitId: target.id, data: {
        title: 'Changed', isBadHabit: true, slipAlertEnabled: false, goalIds: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [],
      } }) })
    }
    let renderer: (import('react-test-renderer').ReactTestRenderer & { unmount: () => void }) | undefined
    try {
      await TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(QueryClientProvider, { client }, React.createElement(Probe))) })
      const toggle = () => renderer!.root.findAll((node) => node.type === Switch)[0]!.props as { checked: boolean; onChange: (checked: boolean) => void }
      expect(toggle().checked).toBe(true)
      await TestRenderer.act(() => { toggle().onChange(false) }); await vi.waitFor(async () => { await TestRenderer.act(async () => {}); expect(toggle().checked).toBe(false) })
      expect(rejectWrite).toBeTypeOf('function')
      const updated = client.getQueryData<HabitDetail>(key)!
      expect(embedded ? updated.children[0] : updated).toMatchObject({ title: 'Changed', reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [] })
      if (!embedded) expect(updated.linkedGoals).toEqual([])
      await TestRenderer.act(() => { rejectWrite(new Error('Update failed')) }); await vi.waitFor(async () => { await TestRenderer.act(async () => {}); expect(toggle().checked).toBe(true) })
      expect(client.getQueryData(key)).toEqual(detail)
    } finally {
      await TestRenderer.act(() => { renderer?.unmount() })
      mocks.useRealQueryHooks = false
      vi.unstubAllGlobals()
      client.clear()
    }
  })

  it('keeps queued inline schedule and text updates in the detail cache', async () => {
    seedHabitState([makeHabit({ id: 'habit-1', title: 'Old title' })], 1)
    mocks.queryClient.setQueryData(habitKeys.detail('habit-1'), {
      ...makeHabit({ id: 'habit-1', title: 'Old title' }),
      children: [],
    })
    const mutation = useUpdateHabit() as unknown as MutationConfig<
      { queued: true; queuedMutationId: string },
      { habitId: string; data: UpdateHabitRequest },
      { previousLists: HabitSnapshotContext['previousLists']; previousDetail: HabitDetail | undefined }
    >
    const variables = {
      habitId: 'habit-1',
      data: { title: 'New title', isBadHabit: false, frequencyUnit: 'Week' as const, frequencyQuantity: 2 },
    }

    const context = await mutation.onMutate?.(variables)
    const result = await mutation.mutationFn(variables)
    mutation.onSettled?.(result, null, variables, context)

    expect(result).toMatchObject({ queued: true })
    expect(mocks.queryClient.getQueryData(habitKeys.detail('habit-1'))).toMatchObject({
      title: 'New title',
      frequencyUnit: 'Week',
      frequencyQuantity: 2,
    })
  })

  it('keeps queued parent edits optimistic without refetching parent details before replay', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    mocks.useRealQueryHooks = true
    const child = makeChild({ id: 'habit-1', title: 'Read' })
    const oldParent = makeDetail({ id: 'old-parent', children: [child] })
    client.setQueryData(habitKeys.detail('old-parent'), oldParent)
    client.setQueryData(habitKeys.detail('offline-habit-parent'), makeDetail({ id: 'offline-habit-parent', children: [] }))
    const refetch = vi.fn(() => Promise.resolve(oldParent))
    const observer = new QueryObserver(client, { queryKey: habitKeys.detail('old-parent'), queryFn: refetch, staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})
    let mutation!: ReturnType<typeof useUpdateHabit>
    function Probe() { mutation = useUpdateHabit(); return null }
    let renderer: { unmount: () => void } | undefined
    try {
      await TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(QueryClientProvider, { client }, React.createElement(Probe))) })
      await TestRenderer.act(async () => {
        const result = await mutation.mutateAsync({ habitId: 'habit-1', data: { title: 'Read together', isBadHabit: false, parentId: 'offline-habit-parent' } })
        expect(result).toMatchObject({ queued: true })
      })
      expect(refetch).not.toHaveBeenCalled()
      expect(client.getQueryData(habitKeys.detail('old-parent'))).toMatchObject({ children: [] })
      expect(client.getQueryData(habitKeys.detail('offline-habit-parent'))).toMatchObject({ children: [expect.objectContaining({ id: 'habit-1', title: 'Read together' })] })
    } finally {
      await TestRenderer.act(() => { renderer?.unmount() })
      unsubscribe()
      mocks.useRealQueryHooks = false
      client.clear()
    }
  })

  it('optimistically moves a habit under a new parent and restores the tree on failure', async () => {
    seedHabitState([
      makeHabit({ id: 'offline-parent-1', title: 'Parent', children: [], hasSubHabits: false, position: 0 }),
      makeHabit({ id: 'habit-1', title: 'Mover', position: 1 }),
    ], 2)

    const mutation = useMoveHabitParent() as unknown as MutationConfig<
      { queued: true; queuedMutationId: string },
      { habitId: string; data: { parentId: string | null } },
      { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >

    const variables = {
      habitId: 'habit-1',
      data: { parentId: 'offline-parent-1' },
    }
    const context = await mutation.onMutate?.(variables)
    let list = getHabitList()
    const parentAfterMove = list[0]

    expect(list.map((habit) => habit.id)).toEqual(['offline-parent-1'])
    expect(parentAfterMove?.hasSubHabits).toBe(true)
    expect(parentAfterMove?.children.map((child) => child.id)).toEqual(['habit-1'])
    expect(parentAfterMove?.children[0]?.position).toBe(0)

    const result = await mutation.mutationFn(variables)
    mutation.onSettled?.(result, null, variables, context)

    expect(queuedMutations()).toEqual([expect.objectContaining({ type: 'moveHabitParent', targetEntityId: 'offline-parent-1', dependsOn: ['offline-parent-1'] })]); expect(listInvalidationCount()).toBe(0)

    mutation.onError?.(new Error('Move failed'), variables, context)

    list = getHabitList()
    expect(list.map((habit) => habit.id)).toEqual(['offline-parent-1', 'habit-1'])
    expect(list[0]?.hasSubHabits).toBe(false)
    expect(list[0]?.children).toEqual([])
  })

  it('shows the undo snackbar when a habit delete succeeds', async () => {
    const mutation = useDeleteHabit() as unknown as AsyncMutationConfig<unknown, string, { deletedIds: string[] }>
    const context = await mutation.onMutate?.('habit-1')
    await mutation.onSuccess?.(undefined, 'habit-1', context)

    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: 'undo.habitDeleted', actionLabel: 'undo.action' })
  })

  it('cancels an offline single delete before Undo restores the habit locally', async () => {
    const mutation = useDeleteHabit() as unknown as AsyncMutationConfig<
      { queued: true; queuedMutationId: string }, string, { previousLists: [] }
    >
    const context = await mutation.onMutate?.('habit-1'); await mutation.onSuccess?.(await mutation.mutationFn('habit-1'), 'habit-1', context)
    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: 'undo.habitDeleted', actionLabel: 'undo.action' }); expect(queuedMutations().map((item) => item.id)).toEqual(['mutation-1']); useAppToastStore.getState().triggerAction(); await vi.waitFor(() => expect(queuedMutations()).toEqual([]))
    expect(mocks.restoreHabitMutate).not.toHaveBeenCalled()
  })

  it.each(['success', 'not-found'] as const)(
    'reconciles a dropped single delete after the final replay response is lost and restore returns %s',
    async (restoreOutcome) => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    let serverHasHabit = restoreOutcome === 'not-found'
    mocks.runQueuedMutation.mockImplementationOnce(() => {
      if (restoreOutcome === 'not-found') {
        return Promise.reject(createApiClientError(404, {
          error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND',
        }, 'Request failed: 404'))
      }
      serverHasHabit = true
      return Promise.resolve({})
    })
    const restore = useRestoreHabit() as unknown as AsyncMutationConfig<unknown, RestoreInput, undefined>
    mocks.restoreHabitMutate.mockImplementationOnce((input: RestoreInput) => executeRestoreMutation(input, restore))
    const mutation = useDeleteHabit() as unknown as AsyncMutationConfig<
      { queued: true; queuedMutationId: string }, string,
      { previousLists: HabitSnapshotContext['previousLists'] }
    >
    const context = await mutation.onMutate?.('habit-1')
    mocks.cancelQueuedDeleteForUndo.mockResolvedValueOnce('dropped')
    useOfflineSyncStore.getState().addDrop({
      id: 'mutation-1', type: 'deleteHabit', lastError: 'response lost',
      mutation: mocks.buildQueuedMutation({
        type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete('habit-1'),
        method: 'DELETE', payload: null,
      }),
    })
    expect(useOfflineSyncStore.getState().drops.map((drop) => drop.id)).toEqual(['mutation-1'])
    await mutation.onSuccess?.({ queued: true, queuedMutationId: 'mutation-1' }, 'habit-1', context)

    const performUndo = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
    storage.setItem.mockClear()
    performUndo()

    await vi.waitFor(() => expect(mocks.restoreHabitMutate).toHaveBeenCalledExactlyOnceWith({
      habitId: 'habit-1', reconcileNotFound: true,
    }))
    expect(useOfflineSyncStore.getState().drops).toEqual([])
    useUIStore.getState().setCalendarShowRecurring(useUIStore.getState().calendarShowRecurring)
    const noticeWrites = storage.setItem.mock.calls.filter(([key]) => key === '@orbit/offline-sync-notices')
    expect(noticeWrites.at(-1)).toEqual([
      '@orbit/offline-sync-notices', expect.stringContaining('"drops":[]'),
    ])
    await vi.waitFor(() => expect(listInvalidationCount()).toBe(2))
    expect(serverHasHabit).toBe(true)
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1'])
    expect(getModalError(useAppToastStore.getState())).toBeUndefined(); expect(useAppToastStore.getState().queue.at(-1)?.toast.message ?? null).toBe(restoreOutcome === 'success' ? 'undo.restored' : null)
  })

  it('leaves the habit count to the server when Undo cancels an offline single delete', async () => {
    seedHabitState([makeHabit({ id: 'habit-1' })], 7)
    const mutation = useDeleteHabit() as unknown as AsyncMutationConfig<
      { queued: true; queuedMutationId: string }, string, { previousLists: readonly (readonly [readonly unknown[], HabitScheduleItem[] | undefined])[] }
    >
    const context = await mutation.onMutate?.('habit-1')
    await mutation.onSuccess?.(await mutation.mutationFn('habit-1'), 'habit-1', context)
    const performUndo = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
    performUndo()
    await vi.waitFor(() => expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.count() }))
    expect(mocks.queryClient.getQueryData(habitKeys.count())).toBe(7)
  })

  it('restores a habit through the queued path, targets the restore endpoint, and confirms', async () => {
    mocks.online = true; fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }))

    const mutation = useRestoreHabit() as unknown as MutationConfig<unknown, string, undefined>

    const result = await mutation.mutationFn('habit-1')
    mutation.onSuccess?.(result, 'habit-1', undefined)
    mutation.onSettled?.(result, null, 'habit-1', undefined)

    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE}${API.habits.restore('habit-1')}`, expect.objectContaining({ method: 'POST' })); expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ kind: 'done', message: 'undo.restored' })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
  })

  it('surfaces an error toast when a habit restore fails', () => {
    const mutation = useRestoreHabit() as unknown as MutationConfig<unknown, string, undefined>

    mutation.onError?.(new Error('boom'), 'habit-1', undefined)

    expect(getModalError(useAppToastStore.getState())?.toast.message).toBe('undo.restoreFailed')
  })

  it('invalidates lists without an error when dropped-delete restore finds a live habit', () => {
    const mutation = useRestoreHabit() as unknown as MutationConfig<
      unknown, { habitId: string; reconcileNotFound: true }, undefined
    >
    const input = { habitId: 'habit-1', reconcileNotFound: true as const }
    const error = createApiClientError(404, {
      error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND',
    }, 'Request failed: 404')

    mutation.onError?.(error, input, undefined)
    mutation.onSettled?.(undefined, error, input, undefined)

    expect(getModalError(useAppToastStore.getState())).toBeUndefined()
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
  })

  it.each([
    { input: { habitId: 'habit-1', reconcileNotFound: true as const }, code: 'SERVER_ERROR' },
    { input: 'habit-1', code: 'HABIT_NOT_FOUND' },
  ])('keeps restore error handling for $code outside dropped-delete reconciliation', ({ input, code }) => {
    const mutation = useRestoreHabit() as unknown as MutationConfig<unknown, typeof input, undefined>
    const error = createApiClientError(code === 'HABIT_NOT_FOUND' ? 404 : 500, {
      error: 'Restore failed', errorCode: code,
    }, 'Restore failed')

    mutation.onError?.(error, input, undefined)

    expect(getModalError(useAppToastStore.getState())?.toast.message).toBe('undo.restoreFailed')
  })

  it('applies streak, profile, gamification, and linked-goal updates on a fresh online completion', () => {
    mocks.state.entries = [
      { key: habitKeys.list({}), value: [makeHabit({ id: 'habit-1', isBadHabit: false })] },
      { key: habitKeys.list({ dateFrom: formatAPIDate(new Date()), dateTo: formatAPIDate(new Date()), includeOverdue: true, completeDay: true }), value: [makeHabit({ id: 'habit-1', isBadHabit: false, isOverdue: true, isCompleted: true })] },
      { key: habitKeys.count(), value: 1 },
      { key: tagKeys.lists(), value: [] },
      {
        key: goalKeys.lists(),
        value: [createMockGoal({ id: 'goal-1', currentValue: 0, targetValue: 10, progressPercentage: 0 })],
      },
      { key: profileKeys.detail(), value: { currentStreak: 0, hasCompletedOnboarding: true } },
      { key: gamificationKeys.profile(), value: { totalXp: 100 } },
    ]

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      unknown
    >
    const response: LogHabitResponse = {
      logId: 'log-1',
      isFirstCompletionToday: true,
      currentStreak: 3,
      xpEarned: 25,
      linkedGoalUpdates: [{ goalId: 'goal-1', title: 'Read 12 Books', newProgress: 4, targetValue: 10 }],
      newAchievementIds: [],
    }

    mutation.onSuccess?.(response, { habitId: 'habit-1', intent: 'log' }, undefined)

    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done')
    const profile = mocks.queryClient.getQueryData(profileKeys.detail()) as { currentStreak: number }
    expect(profile.currentStreak).toBe(3)
    const goal = (mocks.queryClient.getQueryData(goalKeys.lists()) as Goal[])[0]
    expect(goal?.currentValue).toBe(4)
    expect(goal?.progressPercentage).toBe(40)
    const gamification = mocks.queryClient.getQueryData(gamificationKeys.profile()) as { totalXp: number }
    expect(gamification.totalXp).toBe(125)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: gamificationKeys.all })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
    expect(useUIStore.getState().allDoneCelebratedDate).toBe(formatAPIDate(new Date()))
  })

  it('celebrates the last Today log through the real store', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    mocks.state.entries = [{ key, value: [
      makeHabit({ id: 'first', dueDate: today, scheduledDates: [today], isLoggedInRange: true }),
      makeHabit({ id: 'last', dueDate: today, scheduledDates: [today], isLoggedInRange: false }),
    ] }]
    const mutation = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, unknown>

    mutation.onSuccess?.({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 },
      { habitId: 'last', intent: 'log' }, undefined)

    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done')
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
  })

  it('refreshes mounted detail data after an explicit-date completion', () => {
    seedHabitState([makeHabit({ id: 'habit-1' })])
    const mutation = useLogHabit() as unknown as MutationConfig<
      LogHabitResponse,
      LogHabitVariables,
      unknown
    >
    const response: LogHabitResponse = {
      logId: 'log-1',
      isFirstCompletionToday: false,
      currentStreak: 1,
    }

    mutation.onSettled?.(
      response,
      null,
      { habitId: 'habit-1', intent: 'log', date: '2025-01-15' },
      undefined,
    )

    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.lists(), refetchType: 'none' })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.logs('habit-1'), refetchType: 'none',
    })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.metrics('habit-1'), refetchType: 'none',
    })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.summaryPrefix(),
    })
    expect(mocks.queryClient.invalidateQueries).not.toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: gamificationKeys.all, refetchType: 'none' })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('does not celebrate a bad sub-habit completion, and the server sends it no XP', () => {
    seedHabitState([makeHabit({
      id: 'parent-1',
      children: [makeChild({ id: 'bad-child', isBadHabit: true })],
    })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 1 })
    mocks.queryClient.setQueryData(gamificationKeys.profile(), { totalXp: 100 })
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      unknown
    >
    const response: LogHabitResponse = {
      logId: 'log-streak',
      isFirstCompletionToday: true,
      currentStreak: 7,
      xpEarned: 0,
    }

    mutation.onSuccess?.(response, { habitId: 'bad-child', intent: 'log' }, undefined)

    expect(useUIStore.getState().activeCelebration).toBeNull()
    const profile = mocks.queryClient.getQueryData(profileKeys.detail()) as { currentStreak: number }
    expect(profile.currentStreak).toBe(1)
    const gamification = mocks.queryClient.getQueryData(gamificationKeys.profile()) as { totalXp: number }
    expect(gamification.totalXp).toBe(100)
    expect(mocks.queryClient.invalidateQueries).not.toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('banks server XP and refreshes the profile when the cached habit type is stale', () => {
    seedHabitState([makeHabit({ id: 'edited-habit', isBadHabit: true })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 1 })
    mocks.queryClient.setQueryData(gamificationKeys.profile(), { totalXp: 100 })
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      { habitId: string; date?: string },
      unknown
    >
    const response: LogHabitResponse = {
      logId: 'log-edited-habit',
      isFirstCompletionToday: true,
      currentStreak: 3,
      xpEarned: 25,
    }

    mutation.onSuccess?.(response, { habitId: 'edited-habit' }, undefined)

    const gamification = mocks.queryClient.getQueryData(gamificationKeys.profile()) as { totalXp: number }
    expect(gamification.totalXp).toBe(125)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
    expect(useUIStore.getState().activeCelebration).toBeNull()
  })

  it('banks XP and refreshes achievements for a habit that is not in the list cache', () => {
    seedHabitState([makeHabit({ id: 'cached-habit' })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 1 })
    mocks.queryClient.setQueryData(gamificationKeys.profile(), { totalXp: 100 })
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      unknown
    >
    const response: LogHabitResponse = {
      logId: 'log-uncached',
      isFirstCompletionToday: true,
      currentStreak: 3,
      xpEarned: 25,
      newAchievementIds: ['first-week'],
    }

    mutation.onSuccess?.(response, { habitId: 'never-listed', intent: 'log' }, undefined)

    const gamification = mocks.queryClient.getQueryData(gamificationKeys.profile()) as { totalXp: number }
    expect(gamification.totalXp).toBe(125)
    expect(useUIStore.getState().activeCelebration).toBeNull()
  })

  it.each([
    {
      name: 'celebrates a good top-level habit completion',
      habits: [makeHabit({ id: 'good-habit' })],
      habitId: 'good-habit',
      isFirstCompletionToday: true,
      celebrates: true,
      xpEarned: 25,
      expectedXp: 125,
    },
    {
      name: 'does not celebrate or bank XP for a bad top-level habit completion',
      habits: [makeHabit({ id: 'bad-habit', isBadHabit: true })],
      habitId: 'bad-habit',
      isFirstCompletionToday: true,
      celebrates: false,
      xpEarned: 0,
      expectedXp: 100,
    },
    {
      name: 'celebrates a good sub-habit completion',
      habits: [makeHabit({
        id: 'parent-1',
        children: [makeChild({ id: 'good-child' })],
      })],
      habitId: 'good-child',
      isFirstCompletionToday: true,
      celebrates: true,
      xpEarned: 0,
      expectedXp: 100,
    },
    {
      name: 'does not celebrate or bank XP for a bad sub-habit completion',
      habits: [makeHabit({
        id: 'parent-1',
        children: [makeChild({ id: 'bad-child', isBadHabit: true })],
      })],
      habitId: 'bad-child',
      isFirstCompletionToday: true,
      celebrates: false,
      xpEarned: 0,
      expectedXp: 100,
    },
    {
      name: 'does not celebrate an unresolvable habit completion',
      habits: [makeHabit({ id: 'cached-habit' })],
      habitId: 'missing-habit',
      isFirstCompletionToday: true,
      celebrates: false,
      xpEarned: 25,
      expectedXp: 125,
    },
    {
      name: 'does not celebrate a repeat completion',
      habits: [makeHabit({ id: 'good-habit' })],
      habitId: 'good-habit',
      isFirstCompletionToday: false,
      celebrates: false,
      xpEarned: 0,
      expectedXp: 100,
    },
  ])('$name', ({ habits, habitId, isFirstCompletionToday, celebrates, xpEarned, expectedXp }) => {
    seedHabitState(habits)
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 1 })
    mocks.queryClient.setQueryData(gamificationKeys.profile(), { totalXp: 100 })
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      unknown
    >
    const response: LogHabitResponse = {
      logId: 'log-streak',
      isFirstCompletionToday,
      currentStreak: 7,
    }

    mutation.onSuccess?.(response, { habitId, intent: 'log' }, undefined)

    expect(posthogCapture).toHaveBeenCalledExactlyOnceWith('habit_logged'); expect(useUIStore.getState().activeCelebration?.payload ?? null).toEqual(celebrates ? { streak: 7 } : null)
    const profile = mocks.queryClient.getQueryData(profileKeys.detail()) as { currentStreak: number }
    expect(profile.currentStreak).toBe(celebrates ? 7 : 1)
  })

  it('skips all celebrations when a completion is queued offline', () => {
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      unknown
    >

    mutation.onSuccess?.(
      { queued: true, queuedMutationId: 'm-1' },
      { habitId: 'habit-1', intent: 'log' },
      undefined,
    )

    expect(useUIStore.getState().activeCelebration).toBeNull(); expect(useUIStore.getState().allDoneCelebration).toBe(false); expect(useAppToastStore.getState().currentToast?.toast.message).toBe('todayAstra.offlineLog')
  })

  it('says the offline save in the first person only while the guided flows are on', () => {
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)
    const queued = { queued: true, queuedMutationId: 'm-1' }
    const variables: LogHabitVariables = { habitId: 'habit-1', intent: 'log' }
    const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>

    mutation.onSuccess?.(queued, variables, undefined)
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('todayAstra.offlineLog')

    enableTestFlags('orbit_guided_flows')
    const guidedMutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
    guidedMutation.onSuccess?.(queued, variables, undefined)
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('todayAstra.guided.offlineLog')
  })

  it('updates a dated calendar row immediately and restores it when logging fails', async () => {
    const date = '2025-01-15'
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)
    const calendarKey = seedCalendarState(date)
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      LogHabitSnapshotContext
    >
    const variables = { habitId: 'habit-1', date, intent: 'log' as const }

    expect(getCalendarStatus(calendarKey, date)).toBe('missed')
    const context = await mutation.onMutate?.(variables)
    expect(getCalendarStatus(calendarKey, date)).toBe('completed')

    mutation.onError?.(new Error('Log failed'), variables, context)
    expect(getCalendarStatus(calendarKey, date)).toBe('missed')
  })

  it('keeps the dated calendar row patched when the write settles into the offline queue', async () => {
    const date = '2025-01-15'
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)
    const calendarKey = seedCalendarState(date)
    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      LogHabitSnapshotContext
    >
    const variables = { habitId: 'habit-1', date, intent: 'log' as const }

    const context = await mutation.onMutate?.(variables)
    const queuedResult = await mutation.mutationFn(variables)
    mutation.onSettled?.(queuedResult, null, variables, context)

    expect(getCalendarStatus(calendarKey, date)).toBe('completed')
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.calendarPrefix(),
      refetchType: 'none',
    })
  })

  it('rolls back the optimistic completion when logging fails', async () => {
    seedHabitState([makeHabit({ id: 'habit-1', isCompleted: false })], 1)

    const mutation = useLogHabit() as unknown as MutationConfig<
      unknown,
      LogHabitVariables,
      HabitSnapshotContext
    >

    const variables = { habitId: 'habit-1', intent: 'log' as const }
    const context = await mutation.onMutate?.(variables)
    expect(getHabitList()[0]?.isCompleted).toBe(true)

    mutation.onError?.(new Error('Log failed'), variables, context)
    expect(getHabitList()[0]?.isCompleted).toBe(false)
    expect(posthogCapture).not.toHaveBeenCalled()
  })

  it('optimistically removes a recurring skip from the day and rolls it back on failure', async () => {
    const today = '2026-09-12'
    seedHabitState([makeHabit({
      id: 'habit-1', frequencyUnit: 'Day', isCompleted: false,
      dueDate: today, scheduledDates: [today],
      instances: [{ date: today, status: 'Pending', logId: null }],
    })], 1)

    const mutation = useSkipHabit() as unknown as MutationConfig<
      unknown,
      { habitId: string; date?: string },
      HabitSnapshotContext
    >

    const context = await mutation.onMutate?.({ habitId: 'habit-1' })
    expect(getHabitList()[0]?.isCompleted).toBe(false)
    expect(getHabitList()[0]?.scheduledDates).toEqual([])
    expect(getHabitList()[0]?.instances).toEqual([])
    expect(hasHabitScheduleOnDate(getHabitList()[0]!, today)).toBe(false)

    mutation.onError?.(new Error('Skip failed'), { habitId: 'habit-1' }, context)
    expect(getHabitList()[0]?.isCompleted).toBe(false)
    expect(getHabitList()[0]?.scheduledDates).toEqual([today])
    expect(hasHabitScheduleOnDate(getHabitList()[0]!, today)).toBe(true)
  })

  it('reconciles a dropped skip through the undo endpoint', async () => {
    useSkipHabit()
    const undo = mocks.useMutation.mock.calls.at(-2)![0] as MutationConfig<unknown, { habitId: string; skipId: string; previousLists: unknown[]; queuedMutationId: string }, unknown>
    vi.mocked(cancelQueuedSkipForUndo).mockResolvedValueOnce('dropped')
    await undo.mutationFn({ habitId: 'habit-1', skipId: '11111111-1111-4111-8111-111111111111', previousLists: [], queuedMutationId: 'skip-1' })
    expect(queuedMutations()).toEqual([expect.objectContaining({ type: 'undoSkipHabit', endpoint: API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111') })])
  })

  it.each([false, true])('undoes two offline occurrences through their toast actions after a refetch removes the row %s', async (removed) => {
    const client = new QueryClient()
    mocks.useQueryClient.mockReturnValueOnce(client as unknown as ReturnType<typeof mocks.useQueryClient>)
    mocks.useQueryClient.mockReturnValueOnce(client as unknown as ReturnType<typeof mocks.useQueryClient>)
    const key = habitKeys.list({})
    const dates = ['2026-09-12', '2026-09-13']
    client.setQueryData(key, [makeHabit({ isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0,
      dueDate: dates[0], scheduledDates: dates,
      instances: dates.map((date) => ({ date, status: 'Pending', logId: null })) })])
    const skip = useSkipHabit() as unknown as MutationConfig<unknown, { habitId: string; date: string }, HabitSnapshotContext>
    const undo = mocks.useMutation.mock.calls.at(-2)![0] as MutationConfig<unknown,
      { habitId: string; previousLists: HabitSnapshotContext['previousLists']; queuedMutationId: string }, unknown>
    const undoInputs: Parameters<typeof undo.mutationFn>[0][] = []
    for (const date of dates) {
      const input = { habitId: 'habit-1', date }
      const context = await skip.onMutate?.(input)
      const outcome = await skip.mutationFn(input)
      skip.onSuccess?.(outcome, input, context)
      skip.onSettled?.(outcome, null, input, context)
      const undoAction = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
      undoAction()
      undoInputs.push(mocks.restoreHabitMutate.mock.calls.at(-1)![0] as Parameters<typeof undo.mutationFn>[0])
    }
    expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.scheduledDates).toEqual([])
    if (removed) client.setQueryData(key, [])
    for (const [index, input] of undoInputs.entries()) {
      vi.mocked(cancelQueuedSkipForUndo).mockResolvedValueOnce('cancelled')
      const outcome = await undo.mutationFn(input)
      undo.onSuccess?.(outcome, input, undefined)
      expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.scheduledDates).toEqual(dates.slice(0, index + 1))
      expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.flexibleTarget).toBe(index + 1)
    }
    client.clear()
  })

  it('undoes a flexible skip on a refetched row while preserving a later log', async () => {
    const client = new QueryClient()
    mocks.useQueryClient.mockReturnValueOnce(client as unknown as ReturnType<typeof mocks.useQueryClient>)
    mocks.useQueryClient.mockReturnValueOnce(client as unknown as ReturnType<typeof mocks.useQueryClient>)
    const key = habitKeys.list({})
    const date = '2026-09-12'
    const row = makeHabit({ isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0,
      dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending', logId: null }] })
    client.setQueryData(key, [row])
    const skip = useSkipHabit() as unknown as MutationConfig<unknown, { habitId: string; date: string }, HabitSnapshotContext>
    const undo = mocks.useMutation.mock.calls.at(-2)![0] as MutationConfig<unknown,
      { habitId: string; previousLists: HabitSnapshotContext['previousLists']; queuedMutationId: string }, unknown>
    const input = { habitId: row.id, date }
    const context = await skip.onMutate?.(input)
    const outcome = await skip.mutationFn(input)
    skip.onSuccess?.(outcome, input, context)
    const undoAction = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
    undoAction()
    const undoInput = mocks.restoreHabitMutate.mock.calls.at(-1)![0] as Parameters<typeof undo.mutationFn>[0]
    const skipped = client.getQueryData<HabitScheduleItem[]>(key)![0]!
    client.setQueryData(key, [{ ...skipped, flexibleCompleted: 1, isLoggedInRange: true }])
    vi.mocked(cancelQueuedSkipForUndo).mockResolvedValueOnce('cancelled')
    const restored = await undo.mutationFn(undoInput)
    undo.onSuccess?.(restored, undoInput, undefined)
    expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]).toMatchObject({
      flexibleTarget: 2, flexibleCompleted: 1, isLoggedInRange: true,
    })
    client.clear()
  })

  it('keeps an authoritative flexible target when a restored-state refetch finishes before Undo', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    mocks.useRealQueryHooks = true
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const key = habitKeys.list({})
    const date = '2026-09-12'
    const row = makeHabit({ isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0,
      dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending', logId: null }] })
    client.setQueryData(key, [row])
    let skip!: ReturnType<typeof useSkipHabit>
    function Probe() {
      skip = useSkipHabit()
      return null
    }
    let renderer: { unmount: () => void } | undefined
    try {
      await TestRenderer.act(() => {
        renderer = TestRenderer.create(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)))
      })
      mocks.runQueuedMutation.mockResolvedValueOnce(undefined)
      await TestRenderer.act(() => skip.mutateAsync({ habitId: row.id, date }))
      expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]).toMatchObject({ flexibleTarget: 1, scheduledDates: [] })
      const undoAction = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
      let finishUndo!: () => void
      mocks.runQueuedMutation.mockImplementationOnce(() => new Promise<void>((resolve) => { finishUndo = resolve }))
      await TestRenderer.act(() => { undoAction() })
      await vi.waitFor(() => expect(finishUndo).toBeTypeOf('function'))
      const refreshed = { ...row, flexibleCompleted: 1, isLoggedInRange: true }
      await client.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve([refreshed]) })
      expect(client.getQueryData(key)).toEqual([refreshed])
      await TestRenderer.act(() => { finishUndo() })
      await vi.waitFor(() => expect(client.isMutating()).toBe(0))
      expect(client.getQueryData(key)).toEqual([refreshed])
    } finally {
      await TestRenderer.act(() => { renderer?.unmount() })
      mocks.useRealQueryHooks = false
      vi.unstubAllGlobals()
      client.clear()
    }
  })

  it('keeps an actionable undo after restoration fails', () => {
    useSkipHabit()
    const undo = mocks.useMutation.mock.calls.at(-2)![0] as MutationConfig<unknown, { habitId: string; skipId: string; previousLists: unknown[] }, unknown>
    const input = { habitId: 'habit-1', skipId: '11111111-1111-4111-8111-111111111111', previousLists: [] }
    undo.onError?.(new Error('Restore failed'), input, undefined)
    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: 'undo.restoreFailed', actionLabel: 'undo.action' }); useAppToastStore.getState().triggerAction()
    expect(mocks.restoreHabitMutate).toHaveBeenCalledWith(input)
  })

  it('stops undo when the account changes while cancellation is pending', async () => {
    useSkipHabit()
    const undo = mocks.useMutation.mock.calls.at(-2)![0] as MutationConfig<unknown, { habitId: string; skipId: string; previousLists: unknown[]; queuedMutationId: string }, unknown>
    let finish!: () => void
    vi.mocked(cancelQueuedSkipForUndo).mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve('replayed') }))
    const input = { habitId: 'habit-1', skipId: '11111111-1111-4111-8111-111111111111', previousLists: [], queuedMutationId: 'skip-1' }
    const pending = undo.mutationFn(input)
    advanceAccountGeneration()
    finish()
    await expect(pending).rejects.toThrow('Account changed')
    mocks.queryClient.setQueryData.mockClear()
    undo.onSuccess?.(undefined, input, undefined)
    undo.onError?.(new Error('Account changed'), input, undefined)
    expect(queuedMutations()).toEqual([])
    expect(mocks.queryClient.setQueryData).not.toHaveBeenCalled()
    expect(useAppToastStore.getState().currentToast).toBeNull()
  })

  it('ignores a skip completion from a previous account generation', async () => {
    const skip = useSkipHabit() as unknown as MutationConfig<unknown, { habitId: string }, HabitSnapshotContext>
    const input = { habitId: 'habit-1' }
    const context = await skip.onMutate?.(input)
    const result = await skip.mutationFn(input)
    advanceAccountGeneration()
    seedHabitState([makeHabit({ id: 'new-account', title: 'New account' })], 1)
    mocks.queryClient.invalidateQueries.mockClear()
    skip.onSuccess?.(result, input, context)
    skip.onSettled?.(result, null, input, context)
    expect(useAppToastStore.getState().currentToast).toBeNull()
    expect(mocks.queryClient.invalidateQueries).not.toHaveBeenCalled()
    expect(getHabitList()[0]?.id).toBe('new-account')
  })

  it('patches a habit optimistically, invalidates its detail online, and restores it on failure', async () => {
    seedHabitState([makeHabit({ id: 'habit-1', title: 'Exercise' })], 1)

    const mutation = useUpdateHabit() as unknown as MutationConfig<
      unknown,
      { habitId: string; data: { title: string; isBadHabit: boolean } },
      HabitSnapshotContext
    >
    const variables = { habitId: 'habit-1', data: { title: 'Run 5k', isBadHabit: false } }

    const context = await mutation.onMutate?.(variables)
    expect(getHabitList()[0]?.title).toBe('Run 5k')

    mocks.runQueuedMutation.mockResolvedValueOnce({})
    const result = await mutation.mutationFn(variables)
    mutation.onSettled?.(result, null, variables, context)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.detail('habit-1'),
    })

    mutation.onError?.(new Error('Update failed'), variables, context)
    expect(getHabitList()[0]?.title).toBe('Exercise')
  })

  it('reorders habit positions optimistically and restores them on failure', async () => {
    seedHabitState(
      [
        makeHabit({ id: 'habit-1', position: 0 }),
        makeHabit({ id: 'habit-2', position: 1 }),
      ],
      2,
    )

    const mutation = useReorderHabits() as unknown as MutationConfig<
      unknown,
      { positions: { habitId: string; position: number }[] },
      HabitSnapshotContext
    >
    const variables = {
      positions: [
        { habitId: 'habit-1', position: 1 },
        { habitId: 'habit-2', position: 0 },
      ],
    }

    const context = await mutation.onMutate?.(variables)
    const byId = (id: string) => getHabitList().find((habit) => habit.id === id)
    expect(byId('habit-1')?.position).toBe(1)
    expect(byId('habit-2')?.position).toBe(0)

    mutation.onError?.(new Error('Reorder failed'), variables, context)
    expect(byId('habit-1')?.position).toBe(0)
    expect(byId('habit-2')?.position).toBe(1)
  })

  it('optimistically deletes a habit, keeps the count, and restores the list on failure', async () => {
    seedHabitState([makeHabit({ id: 'habit-1' }), makeHabit({ id: 'habit-2' })], 2)

    const mutation = useDeleteHabit() as unknown as MutationConfig<
      unknown,
      string,
      HabitSnapshotContext
    >

    const context = await mutation.onMutate?.('habit-1')
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-2'])
    expect(getCount()).toBe(2)

    mutation.onError?.(new Error('Delete failed'), 'habit-1', context)
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1', 'habit-2'])
    expect(getCount()).toBe(2)
  })

  it('removes a queued child from the mounted detail tree and restores it on failure', async () => {
    seedHabitState([
      makeHabit({ id: 'parent-1', children: [makeChild({ id: 'child-1' })] }),
    ], 2)
    const originalDetail = makeDetail({
      id: 'parent-1',
      children: [makeChild({ id: 'child-1' })],
    })
    mocks.queryClient.setQueryData(habitKeys.detail('parent-1'), originalDetail)
    const mutation = useDeleteHabit() as unknown as MutationConfig<
      unknown,
      string,
      HabitSnapshotContext & { detailUpdates: HabitDetailUpdates }
    >

    const context = await mutation.onMutate?.('child-1')
    expect(
      (mocks.queryClient.getQueryData(habitKeys.detail('parent-1')) as HabitDetail).children,
    ).toEqual([])

    mutation.onError?.(new Error('Delete failed'), 'child-1', context)
    expect(
      (mocks.queryClient.getQueryData(habitKeys.detail('parent-1')) as HabitDetail).children,
    ).toHaveLength(1)
  })

  it('inserts an optimistic duplicate with an incremented count and rolls back on failure', async () => {
    seedHabitState([makeHabit({ id: 'habit-1', title: 'Exercise' })], 1)
    mocks.state.tempIds = ['offline-dup-1']

    const mutation = useDuplicateHabit() as unknown as MutationConfig<
      unknown,
      string,
      { previousLists: HabitSnapshotContext['previousLists']; tempId: string | null }
    >

    const context = await mutation.onMutate?.('habit-1')
    const duplicate = getHabitList().find((habit) => habit.id === 'offline-dup-1')
    expect(duplicate?.title).toBe('Exercise')
    expect(getCount()).toBe(2)
    expect(context?.tempId).toBe('offline-dup-1')

    mutation.onError?.(new Error('Duplicate failed'), 'habit-1', context)
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1'])
    expect(getCount()).toBe(1)
  })

  it('skips the optimistic duplicate when the source habit is missing from the cache', async () => {
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)

    const mutation = useDuplicateHabit() as unknown as MutationConfig<
      unknown,
      string,
      { previousLists: HabitSnapshotContext['previousLists']; tempId: string | null }
    >

    const context = await mutation.onMutate?.('missing-habit')
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1'])
    expect(getCount()).toBe(1)
    expect(context?.tempId).toBeNull()
  })

  it('inserts a batch of optimistic habits without predicting the count and rolls back on failure', async () => {
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)

    const mutation = useBulkCreateHabits() as unknown as MutationConfig<
      unknown,
      { habits: { title: string }[]; __offlineTempIds?: string[] },
      { previousLists: HabitSnapshotContext['previousLists']; createdCount: number }
    >
    mocks.state.tempIds = ['offline-bulk-1', 'offline-bulk-2']
    const variables = { habits: [{ title: 'Read' }, { title: 'Meditate' }] }

    const context = await mutation.onMutate?.(variables)
    expect(getHabitList().map((habit) => habit.title)).toEqual(['Exercise', 'Read', 'Meditate'])
    expect(getCount()).toBe(1)
    expect(context?.createdCount).toBe(2)

    mutation.onError?.(new Error('Bulk create failed'), variables, context)
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1'])
    expect(getCount()).toBe(1)
  })

  it('optimistically deletes many habits while leaving the count to the server', async () => {
    seedHabitState(
      [
        makeHabit({ id: 'habit-1' }),
        makeHabit({ id: 'habit-2' }),
        makeHabit({ id: 'habit-3' }),
      ],
      3,
    )

    const mutation = useBulkDeleteHabits() as unknown as MutationConfig<
      unknown,
      string[],
      { previousLists: HabitSnapshotContext['previousLists'] }
    >

    const context = await mutation.onMutate?.(['habit-1', 'habit-2'])
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-3'])
    expect(getCount()).toBe(3)

    mocks.runQueuedMutation.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
    const result = await mutation.mutationFn(['habit-1', 'habit-2'])
    mutation.onSettled?.(result, null, ['habit-1', 'habit-2'], context)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.count() })

    mutation.onError?.(new Error('Bulk delete failed'), ['habit-1', 'habit-2'], context)
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1', 'habit-2', 'habit-3'])
    expect(getCount()).toBe(3)
  })

  it('keeps cascade deletes blocked while bulk log and skip remain replayable', async () => {
    seedHabitState([makeHabit({ hasSubHabits: true })], 1)
    const bulkDelete = useBulkDeleteHabits() as unknown as MutationConfig<
      unknown,
      string[],
      HabitSnapshotContext
    >
    const bulkLog = useBulkLogHabits() as unknown as MutationConfig<
      unknown,
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const bulkSkip = useBulkSkipHabits() as unknown as MutationConfig<
      unknown,
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >

    const selected = ['habit-1']
    await bulkDelete.onMutate?.(selected)
    await bulkDelete.mutationFn(selected)
    await bulkLog.mutationFn([{ habitId: 'habit-1' }])
    await bulkSkip.mutationFn([{ habitId: 'habit-1' }])

    expect(mocks.runQueuedMutation.mock.calls.map(([options]) => options.mutation.type)).toEqual([
      'bulkCascadeDeleteHabits',
      'bulkLogHabits',
      'bulkSkipHabits',
    ])
  })

  it('restores every bulk optimistic update after an offline refusal without changing reminders', async () => {
    seedHabitState([
      makeHabit({ id: 'habit-1', isCompleted: false }),
      makeHabit({ id: 'habit-2', isCompleted: false }),
    ], 2)

    const bulkDelete = useBulkDeleteHabits() as unknown as MutationConfig<
      { results: unknown[]; ambiguousIds: string[]; offlineFailureIds: string[] },
      string[],
      { previousLists: HabitSnapshotContext['previousLists'] }
    >
    const deleteVariables = ['habit-1', 'habit-2']
    const deleteContext = await bulkDelete.onMutate?.(deleteVariables)
    mocks.runQueuedMutation
      .mockRejectedValueOnce(new mocks.OfflineMutationPreflightError())
      .mockRejectedValueOnce(new mocks.OfflineMutationPreflightError())
    const deleteResult = await bulkDelete.mutationFn(deleteVariables)
    bulkDelete.onSuccess?.(deleteResult, deleteVariables, deleteContext)

    expect(deleteResult.offlineFailureIds).toEqual(deleteVariables)
    expect(deleteResult.ambiguousIds).toEqual([])
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1', 'habit-2'])
    expect(getCount()).toBe(2)

    const bulkLog = useBulkLogHabits() as unknown as MutationConfig<
      { results: unknown[]; ambiguousIds: string[]; offlineFailureIds: string[] },
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const logVariables = [{ habitId: 'habit-1' }, { habitId: 'habit-2' }]
    const logContext = await bulkLog.onMutate?.(logVariables)
    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 0,
      activeDays: [],
    })
    mocks.runQueuedMutation.mockRejectedValueOnce(new mocks.OfflineMutationPreflightError())
    const logResult = await bulkLog.mutationFn(logVariables)
    bulkLog.onSuccess?.(logResult, logVariables, logContext)

    expect(logResult.offlineFailureIds).toEqual(['habit-1', 'habit-2'])
    expect(logResult.ambiguousIds).toEqual([])
    expect(getHabitList().every((habit) => !habit.isCompleted)).toBe(true)
    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 0,
      activeDays: [],
    })

    const bulkSkip = useBulkSkipHabits() as unknown as MutationConfig<
      { results: unknown[]; ambiguousIds: string[]; offlineFailureIds: string[] },
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const skipVariables = [{ habitId: 'habit-1' }, { habitId: 'habit-2' }]
    const skipContext = await bulkSkip.onMutate?.(skipVariables)
    mocks.runQueuedMutation.mockRejectedValueOnce(new mocks.OfflineMutationPreflightError())
    const skipResult = await bulkSkip.mutationFn(skipVariables)
    bulkSkip.onSuccess?.(skipResult, skipVariables, skipContext)

    expect(skipResult.offlineFailureIds).toEqual(['habit-1', 'habit-2'])
    expect(skipResult.ambiguousIds).toEqual([])
    expect(getHabitList().every((habit) => !habit.isCompleted)).toBe(true)
  })

  it('keeps every post-send bulk failure ambiguous and refreshes the list', async () => {
    seedHabitState([
      makeHabit({ id: 'habit-1', isCompleted: false }),
      makeHabit({ id: 'habit-2', isCompleted: false }),
    ], 2)

    const deleteVariables = ['habit-1', 'habit-2']
    const bulkDelete = useBulkDeleteHabits() as unknown as MutationConfig<
      { results: unknown[]; ambiguousIds: string[]; offlineFailureIds: string[] },
      string[],
      { previousLists: HabitSnapshotContext['previousLists'] }
    >
    const deleteContext = await bulkDelete.onMutate?.(deleteVariables)
    mocks.runQueuedMutation
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockRejectedValueOnce(new TypeError('Network request failed'))
    const deleteResult = await bulkDelete.mutationFn(deleteVariables)
    bulkDelete.onSuccess?.(deleteResult, deleteVariables, deleteContext)
    bulkDelete.onSettled?.(deleteResult, null, deleteVariables, deleteContext)

    expect(deleteResult).toEqual({
      results: [],
      ambiguousIds: deleteVariables,
      offlineFailureIds: [],
      queuedDeletes: [],
    })
    expect(getHabitList()).toEqual([])

    seedHabitState([
      makeHabit({ id: 'habit-1', isCompleted: false }),
      makeHabit({ id: 'habit-2', isCompleted: false }),
    ], 2)
    const logVariables = [{ habitId: 'habit-1' }, { habitId: 'habit-2' }]
    const bulkLog = useBulkLogHabits() as unknown as MutationConfig<
      BulkLogOutcome,
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const logContext = await bulkLog.onMutate?.(logVariables)
    mocks.runQueuedMutation.mockRejectedValueOnce(new TypeError('Network request failed'))
    const logResult = await bulkLog.mutationFn(logVariables)
    bulkLog.onSuccess?.(logResult, logVariables, logContext)
    bulkLog.onSettled?.(logResult, null, logVariables, logContext)

    expect(logResult).toEqual({
      results: [],
      streakResponses: [],
      ambiguousIds: ['habit-1', 'habit-2'],
      offlineFailureIds: [],
      hasConfirmedSuccess: false,
      retryChunks: [{ items: expect.any(Array), idempotencyKey: expect.any(String) }],
      queuedIds: [],
    })
    expect(getHabitList().every((habit) => !habit.isCompleted)).toBe(true)
    expect(useReviewReminderStore.getState().completionCount).toBe(0)

    seedHabitState([
      makeHabit({ id: 'habit-1', isCompleted: false }),
      makeHabit({ id: 'habit-2', isCompleted: false }),
    ], 2)
    const skipVariables = [{ habitId: 'habit-1' }, { habitId: 'habit-2' }]
    const bulkSkip = useBulkSkipHabits() as unknown as MutationConfig<
      { results: unknown[]; ambiguousIds: string[]; offlineFailureIds: string[] },
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const skipContext = await bulkSkip.onMutate?.(skipVariables)
    mocks.runQueuedMutation.mockRejectedValueOnce(new TypeError('Network request failed'))
    const skipResult = await bulkSkip.mutationFn(skipVariables)
    bulkSkip.onSuccess?.(skipResult, skipVariables, skipContext)
    bulkSkip.onSettled?.(skipResult, null, skipVariables, skipContext)

    expect(skipResult).toEqual({
      results: [],
      ambiguousIds: ['habit-1', 'habit-2'],
      offlineFailureIds: [],
      retryChunks: [{ items: skipVariables, idempotencyKey: expect.any(String) }],
      queuedIds: [],
    })
    expect(getHabitList().every((habit) => !habit.isCompleted)).toBe(true)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
  })

  it('offers Undo for successful bulk deletes and restores only those habits', async () => {
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      unknown,
      string[],
      unknown
    >
    await mutation.onSuccess?.({
      results: [
        { status: 'Success', habitId: 'habit-1' },
        { status: 'Failed', habitId: 'habit-2' },
        { status: 'Success', habitId: 'habit-3' },
      ],
      offlineFailureIds: [],
      queuedDeletes: [],
    }, ['habit-1', 'habit-2', 'habit-3'], await mutation.onMutate?.(['habit-1', 'habit-2', 'habit-3']))

    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: 'undo.habitsDeleted:{"count":2}', actionLabel: 'undo.action' }); useAppToastStore.getState().triggerAction()
    await vi.waitFor(() => expect(mocks.restoreHabitMutate).toHaveBeenCalledTimes(1))
    expect(mocks.restoreHabitMutate).toHaveBeenCalledWith({ habitIds: ['habit-1', 'habit-3'], reconcileNotFoundIds: [] })
  })

  it('does not offer Undo when no bulk delete succeeds', async () => {
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      unknown,
      string[],
      unknown
    >
    await mutation.onSuccess?.({
      results: [{ status: 'Failed', habitId: 'habit-1' }],
      offlineFailureIds: [],
      queuedDeletes: [],
    }, ['habit-1'], await mutation.onMutate?.(['habit-1']))
    expect(useAppToastStore.getState().currentToast).toBeNull()
  })

  it('restores a selected parent once when its child is also selected', async () => {
    seedHabitState([makeHabit({
      id: 'parent', children: [makeChild({ id: 'child' })], hasSubHabits: true,
    })], 2)
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      unknown,
      string[],
      unknown
    >
    const context = await mutation.onMutate?.(['parent', 'child'])
    await mutation.onSuccess?.({
      results: [
        { status: 'Success', habitId: 'parent' },
        { status: 'Success', habitId: 'child' },
      ],
      offlineFailureIds: [],
      queuedDeletes: [],
    }, ['parent', 'child'], context)

    const performUndo = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
    performUndo()
    await vi.waitFor(() => expect(mocks.restoreHabitMutate).toHaveBeenCalledTimes(1))
    expect(mocks.restoreHabitMutate).toHaveBeenCalledWith({ habitIds: ['parent'], reconcileNotFoundIds: [] })
  })

  it('cancels a queued offline bulk delete before Undo restores locally', async () => {
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      unknown,
      string[],
      unknown
    >
    const ids = ['habit-1']; const context = await mutation.onMutate?.(ids)
    const result = await mutation.mutationFn(ids)
    expect(result).toMatchObject({
      queuedDeletes: [{ habitId: 'habit-1', mutationId: 'mutation-1' }],
    })
    await mutation.onSuccess?.(result, ids, context)
    useAppToastStore.getState().triggerAction(); await vi.waitFor(() => expect(queuedMutations()).toEqual([]))
    expect(mocks.restoreHabitMutate).not.toHaveBeenCalled()
  })

  it('reconciles a failed queued bulk delete and restores the cached list offline', async () => {
    seedHabitState([makeHabit({ id: 'habit-1' })], 1)
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      unknown,
      string[],
      { previousLists: HabitSnapshotContext['previousLists']; deletedCount: number }
    >
    const context = await mutation.onMutate?.(['habit-1'])
    expect(getHabitList()).toEqual([])
    mocks.cancelQueuedDeleteForUndo.mockResolvedValueOnce('uncertain')
    await mutation.onSuccess?.({
      results: [{ status: 'Success', habitId: 'habit-1' }],
      offlineFailureIds: [],
      queuedDeletes: [{ habitId: 'habit-1', mutationId: 'mutation-1' }],
    }, ['habit-1'], context)

    expect(getHabitList()).toEqual([])

    const performUndo = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
    performUndo()
    await vi.waitFor(() => expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1']))
    await vi.waitFor(() => expect(mocks.restoreHabitMutate).toHaveBeenCalledExactlyOnceWith({ habitIds: ['habit-1'], reconcileNotFoundIds: [] }))
  })

  it.each(['success', 'not-found'] as const)(
    'reconciles a dropped bulk delete after the final replay response is lost and restore returns %s',
    async (restoreOutcome) => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    seedHabitState([makeHabit({ id: 'habit-1' }), makeHabit({ id: 'habit-2' })], 2)
    const restore = useBulkRestoreHabits() as unknown as AsyncMutationConfig<unknown, { habitIds: string[]; reconcileNotFoundIds?: string[] }, undefined>
    mocks.online = true
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({
      results: ['habit-1', 'habit-2'].map((habitId, index) => restoreOutcome === 'not-found'
        ? { index, status: 'Failed', habitId, error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }
        : { index, status: 'Success', habitId }),
    })))
    mocks.restoreHabitMutate.mockImplementationOnce((input: { habitIds: string[]; reconcileNotFoundIds?: string[] }) => {
      void restore.mutationFn(input).then((result) => { void restore.onSuccess?.(result, input, undefined); void restore.onSettled?.(result, null, input, undefined) })
    })
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      { results: { status: 'Success'; habitId: string }[]; offlineFailureIds: string[]; queuedDeletes: { habitId: string; mutationId: string }[] },
      string[],
      { previousLists: HabitSnapshotContext['previousLists']; deletedCount: number }
    >
    const context = await mutation.onMutate?.(['habit-1', 'habit-2'])
    mocks.cancelQueuedDeleteForUndo.mockResolvedValue('dropped')
    useOfflineSyncStore.getState().addDrop({
      id: 'mutation-1', type: 'bulkDeleteHabits', lastError: 'response lost',
      mutation: mocks.buildQueuedMutation({
        type: 'bulkDeleteHabits', scope: 'habits', endpoint: API.habits.bulk,
        method: 'DELETE', payload: { habitIds: ['habit-1', 'habit-2'] },
      }),
    })
    expect(useOfflineSyncStore.getState().drops.map((drop) => drop.id)).toEqual(['mutation-1'])
    await mutation.onSuccess?.({
      results: [
        { status: 'Success', habitId: 'habit-1' },
        { status: 'Success', habitId: 'habit-2' },
      ],
      offlineFailureIds: [],
      queuedDeletes: [
        { habitId: 'habit-1', mutationId: 'mutation-1' },
        { habitId: 'habit-2', mutationId: 'mutation-1' },
      ],
    }, ['habit-1', 'habit-2'], context)

    const performUndo = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
    storage.setItem.mockClear()
    performUndo()

    await vi.waitFor(() => expect(mocks.restoreHabitMutate).toHaveBeenCalledTimes(1))
    expect(useOfflineSyncStore.getState().drops).toEqual([])
    useUIStore.getState().setCalendarShowRecurring(useUIStore.getState().calendarShowRecurring)
    const noticeWrites = storage.setItem.mock.calls.filter(([key]) => key === '@orbit/offline-sync-notices')
    expect(noticeWrites.at(-1)).toEqual([
      '@orbit/offline-sync-notices', expect.stringContaining('"drops":[]'),
    ])
    expect(mocks.restoreHabitMutate).toHaveBeenCalledExactlyOnceWith({ habitIds: ['habit-1', 'habit-2'], reconcileNotFoundIds: ['habit-1', 'habit-2'] })
    const restoreRequests = fetchMock.mock.calls.filter(([url]) => String(url).endsWith(API.habits.bulkRestore))
    expect(restoreRequests).toHaveLength(1)
    expect(restoreRequests[0]![1]).toMatchObject({ method: 'POST', body: JSON.stringify({ habitIds: ['habit-1', 'habit-2'] }) })
    expect(getHabitList().map((habit) => habit.id)).toEqual(['habit-1', 'habit-2'])
    expect(getModalError(useAppToastStore.getState())).toBeUndefined(); expect(useAppToastStore.getState().queue.at(-1)?.toast.message ?? null).toBe(restoreOutcome === 'success' ? 'undo.habitsRestored:{"count":2}' : null)
  })

  it('restores rejected bulk deletes while keeping accepted items removed', async () => {
    seedHabitState([makeHabit({ id: 'accepted' }), makeHabit({ id: 'rejected' })], 2)
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      { results: { status: 'Success' | 'Failed'; habitId: string }[]; offlineFailureIds: string[]; queuedDeletes: { habitId: string; mutationId: string }[] },
      string[],
      { previousLists: HabitSnapshotContext['previousLists']; deletedCount: number }
    >
    const context = await mutation.onMutate?.(['accepted', 'rejected'])
    expect(getHabitList()).toEqual([])

    await mutation.onSuccess?.({ results: [
      { status: 'Success', habitId: 'accepted' },
      { status: 'Failed', habitId: 'rejected' },
    ], offlineFailureIds: [], queuedDeletes: [] }, ['accepted', 'rejected'], context)

    expect(getHabitList().map((habit) => habit.id)).toEqual(['rejected'])
  })

  it('restores a selected parent once after its queued bulk delete replays', async () => {
    seedHabitState([makeHabit({
      id: 'parent', children: [makeChild({ id: 'child' })], hasSubHabits: true,
    })], 2)
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      unknown,
      string[],
      { previousLists: HabitSnapshotContext['previousLists']; deletedCount: number }
    >
    const context = await mutation.onMutate?.(['parent', 'child'])
    let finishReplay!: () => void
    mocks.cancelQueuedDeleteForUndo.mockImplementationOnce(() => new Promise((resolve) => {
      finishReplay = () => resolve('replayed')
    }))
    await mutation.onSuccess?.({
      results: [
        { status: 'Success', habitId: 'parent' },
        { status: 'Success', habitId: 'child' },
      ],
      offlineFailureIds: [],
      queuedDeletes: [
        { habitId: 'parent', mutationId: 'mutation-1' },
        { habitId: 'child', mutationId: 'mutation-2' },
      ],
    }, ['parent', 'child'], context)

    const performUndo = mocks.showUndoToast.mock.calls.at(-1)![1] as () => void
    enqueue({ ...mocks.buildQueuedMutation({ type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete('child'), method: 'DELETE', payload: { queuedAsChildless: true }, entityType: 'habit', targetEntityId: 'child' }), id: 'mutation-2' }); performUndo()
    expect(mocks.restoreHabitMutate).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(queuedMutations()).toEqual([]))
    await vi.waitFor(() => expect(finishReplay).toBeTypeOf('function'))
    finishReplay()
    await vi.waitFor(() => expect(mocks.restoreHabitMutate).toHaveBeenCalled())
    expect(mocks.restoreHabitMutate).toHaveBeenCalledExactlyOnceWith({ habitIds: ['parent'], reconcileNotFoundIds: [] })
  })

  it('shows the singular bulk Undo toast for one deleted habit', async () => {
    const mutation = useBulkDeleteHabits() as unknown as AsyncMutationConfig<
      unknown, string[], unknown
    >
    await mutation.onSuccess?.({
      results: [{ status: 'Success', habitId: 'habit-1' }],
      offlineFailureIds: [],
      queuedDeletes: [],
    }, ['habit-1'], await mutation.onMutate?.(['habit-1']))
    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: 'undo.habitsDeleted:{"count":1}', actionLabel: 'undo.action' })
  })

  it('optimistically skips dated and undated occurrences and restores them on failure', async () => {
    seedHabitState(
      [
        makeHabit({ id: 'habit-1', isCompleted: false, scheduledDates: [formatAPIDate(new Date())] }),
        makeHabit({ id: 'habit-2', isCompleted: false, scheduledDates: ['2025-02-01'] }),
      ],
      2,
    )

    const mutation = useBulkSkipHabits() as unknown as MutationConfig<
      unknown,
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const variables = [
      { habitId: 'habit-1' },
      { habitId: 'habit-2', date: '2025-02-01' },
    ]

    const context = await mutation.onMutate?.(variables)
    expect(getHabitList().find((habit) => habit.id === 'habit-1')?.isCompleted).toBe(false)
    expect(getHabitList().find((habit) => habit.id === 'habit-2')?.isCompleted).toBe(false)

    expect(getHabitList().find((habit) => habit.id === 'habit-1')?.scheduledDates).not.toContain(formatAPIDate(new Date()))
    expect(getHabitList().find((habit) => habit.id === 'habit-2')?.scheduledDates).not.toContain('2025-02-01')

    mutation.onError?.(new Error('Bulk skip failed'), variables, context)
    expect(getHabitList().find((habit) => habit.id === 'habit-1')?.isCompleted).toBe(false)
  })

  it.each([false, true])('restores only the rejected sibling after a mixed bulk skip result with continuation=%s', async (continuation) => {
    seedHabitState([
      makeHabit({
        id: 'parent',
        hasSubHabits: true,
        children: [
          makeChild({ id: 'child-accepted', isCompleted: false, scheduledDates: [formatAPIDate(new Date())] }),
          makeChild({ id: 'child-rejected', isCompleted: false, scheduledDates: [formatAPIDate(new Date())] }),
        ],
      }),
    ], 3)
    const items = [
      { habitId: 'child-accepted' },
      { habitId: 'child-rejected' },
    ]
    const variables = continuation ? {
      items, parentPromptContinuation: [{ habitId: 'parent', date: formatAPIDate(new Date()), mode: 'log' as const }],
    } : items
    const mutation = useBulkSkipHabits() as unknown as MutationConfig<
      { results: { index: number; status: 'Success' | 'Failed'; habitId: string; error: string | null }[] },
      typeof variables,
      HabitSnapshotContext
    >
    const mixedResult = {
      results: [
        { index: 0, status: 'Success' as const, habitId: 'child-accepted', error: null },
        { index: 1, status: 'Failed' as const, habitId: 'child-rejected', error: 'Rejected' },
      ],
    }
    mocks.runQueuedMutation.mockResolvedValueOnce(mixedResult)

    const context = await mutation.onMutate?.(variables)
    const result = await mutation.mutationFn(variables)
    mutation.onSuccess?.(result, variables, context)

    const children = getHabitList()[0]?.children
    expect(children?.find((habit) => habit.id === 'child-accepted')?.isCompleted).toBe(false)
    expect(children?.find((habit) => habit.id === 'child-accepted')?.scheduledDates).not.toContain(formatAPIDate(new Date()))
    expect(children?.find((habit) => habit.id === 'child-rejected')?.isCompleted).toBe(false)
    expect(children?.find((habit) => habit.id === 'child-rejected')?.scheduledDates).toContain(formatAPIDate(new Date()))
  })

  it('restores the list when a bulk log fails', async () => {
    seedHabitState(
      [
        makeHabit({ id: 'habit-1', isCompleted: false }),
        makeHabit({ id: 'habit-2', isCompleted: false }),
      ],
      2,
    )

    const mutation = useBulkLogHabits() as unknown as MutationConfig<
      unknown,
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const variables = [
      { habitId: 'habit-1' },
      { habitId: 'habit-2', date: '2025-02-01' },
    ]

    const context = await mutation.onMutate?.(variables)
    expect(getHabitList().every((habit) => habit.isCompleted)).toBe(true)

    mutation.onError?.(new Error('Bulk log failed'), variables, context)
    expect(getHabitList().every((habit) => habit.isCompleted)).toBe(false)
  })

  it('restores only the rejected sibling after a mixed bulk log result', async () => {
    seedHabitState([
      makeHabit({
        id: 'parent',
        hasSubHabits: true,
        children: [
          makeChild({ id: 'child-accepted', isCompleted: false }),
          makeChild({ id: 'child-rejected', isCompleted: false }),
        ],
      }),
    ], 3)
    const mutation = useBulkLogHabits() as unknown as MutationConfig<
      BulkLogOutcome,
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const variables = [
      { habitId: 'child-accepted', date: '2026-08-28' },
      { habitId: 'child-rejected', date: '2026-08-29' },
    ]
    const mixedResult = {
      results: [
        { index: 0, status: 'Success' as const, habitId: 'child-accepted', logId: 'log-1', error: null },
        { index: 1, status: 'Failed' as const, habitId: 'child-rejected', logId: null, error: 'Rejected' },
      ],
    }
    mocks.runQueuedMutation.mockResolvedValueOnce(mixedResult)

    const context = await mutation.onMutate?.(variables)
    const result = await mutation.mutationFn(variables)
    mutation.onSuccess?.(result, variables, context)

    const children = getHabitList()[0]?.children
    expect(children?.find((habit) => habit.id === 'child-accepted')?.isCompleted).toBe(true)
    expect(children?.find((habit) => habit.id === 'child-rejected')?.isCompleted).toBe(false)
    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 1,
      activeDays: ['2026-08-28'],
    })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('leaves the profile untouched when a bulk log is only queued offline', async () => {
    const mutation = useBulkLogHabits() as unknown as MutationConfig<
      BulkLogOutcome,
      { habitId: string; date?: string }[],
      HabitSnapshotContext
    >
    const variables = [{ habitId: 'habit-1' }]
    const context = await mutation.onMutate?.(variables)
    const result = await mutation.mutationFn(variables)

    mutation.onSuccess?.(result, variables, context)

    expect(mocks.queryClient.invalidateQueries).not.toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })
})

 it('drops an empty search page after creating its named habit offline before reconnect', async () => {
  const { QueryClient } = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')
  const client = new QueryClient()
  mocks.useQueryClient.mockReturnValueOnce(client as unknown as typeof mocks.queryClient)
  const key = habitKeys.search({ search: 'yoga', page: 1 })
  client.setQueryData(key, { items: [], page: 1, pageSize: 20, totalCount: 0, totalPages: 0 })
  client.setQueryData(habitKeys.list({}), [])
  const mutation = useCreateHabit() as unknown as MutationConfig<{ id: string; queued: true; queuedMutationId: string }, CreateHabitRequest, { previousLists: unknown; tempId: string }>
  const request: CreateHabitRequest = { title: 'yoga', frequencyUnit: 'Day' }
  const context = await mutation.onMutate?.(request)
  const response = await mutation.mutationFn(request)
  mutation.onSettled?.(response, null, request, context)
  expect(client.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.map((habit) => habit.title)).toEqual(['yoga'])
  expect(client.getQueryData(key)).toBeUndefined()
  expect(client.isFetching()).toBe(0)
  client.clear()
})


describe('day completion after skipping', () => {
  it('does not celebrate another account when a bulk skip callback arrives late', async () => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const client = new QueryClient()
    mocks.useQueryClient.mockReturnValueOnce(client as unknown as typeof mocks.queryClient)
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    client.setQueryData(key, [makeHabit({ id: 'old-account-habit', dueDate: today, scheduledDates: [today] })])
    const mutation = useBulkSkipHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
    const requests = [{ habitId: 'old-account-habit' }]
    const context = await mutation.onMutate?.(requests)
    mocks.runQueuedMutation.mockResolvedValueOnce({ results: [{ index: 0, status: 'Success', habitId: requests[0]!.habitId, error: null }] })
    const response = await mutation.mutationFn(requests)
    advanceAccountGeneration()
    client.setQueryData(key, [makeHabit({ id: 'new-account-habit', dueDate: today, scheduledDates: [today], isCompleted: true, isLoggedInRange: true })])
    try {
      await Promise.resolve(mutation.onSuccess?.(response, requests, context))
      expect(store.getState().activeCelebration).toBeNull()
      expect(store.getState().allDoneCelebratedDate).toBe('')
    } finally {
      mocks.useRealUIStore = false
      client.clear()
    }
  })

  it.each([1, 3])('celebrates %i confirmed skips once and ignores a later added habit', async (count) => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebratedDate: '' })
    mocks.useRealUIStore = true
    const client = new QueryClient()
    mocks.useQueryClient.mockReturnValueOnce(client as unknown as typeof mocks.queryClient)
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    const items = Array.from({ length: count }, (_, index) => makeHabit({ id: `skip-${index}`, dueDate: today, scheduledDates: [today] }))
    client.setQueryData(key, items)
    const mutation = useBulkSkipHabits() as unknown as MutationConfig<unknown, { habitId: string; date: string }[], unknown>
    const skip = async (requests: { habitId: string; date: string }[]) => {
      const context = await mutation.onMutate?.(requests)
      mocks.runQueuedMutation.mockResolvedValueOnce({ results: requests.map((item, index) => ({ index, status: 'Success', habitId: item.habitId, error: null })) })
      await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(requests), requests, context))
    }
    try {
      await skip(items.map((item) => ({ habitId: item.id, date: today })))
      expect(store.getState().activeCelebration).toMatchObject({ kind: 'all-done', payload: { count } })
      store.getState().completeActiveCelebration()
      client.setQueryData(key, [makeHabit({ id: 'later', dueDate: today, scheduledDates: [today] })])
      await skip([{ habitId: 'later', date: today }])
      expect(store.getState().activeCelebration).toBeNull()
    } finally {
      mocks.useRealUIStore = false
      client.clear()
    }
  })
})

describe('daily streak moment after confirmed logging', () => {
  it.each([
    { name: 'second completion', first: false, streak: 5 },
    { name: 'repeated first response', first: true, streak: 6 },
    { name: 'past-day log', first: true, streak: 6, date: '2000-01-01' },
    { name: 'slip', first: true, streak: 6, bad: true },
    { name: 'unchanged streak', first: true, streak: 5 },
    { name: 'unlog', first: true, streak: 6, intent: 'unlog' as const },
    { name: 'milestone', first: true, streak: 7 },
  ])('shows the first extension once and excludes $name', async (scenario) => {
    const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const store = actual.useUIStore
    mocks.useRealUIStore = true
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    seedHabitState([makeHabit({ id: 'habit-1' })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4 })
    const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
    const firstLog = { habitId: 'habit-1', intent: 'log' as const }
    const firstContext = await mutation.onMutate?.(firstLog)
    mutation.onSuccess?.({ logId: 'confirmed-log', isFirstCompletionToday: true, previousStreak: 4, currentStreak: 5 }, firstLog, firstContext)
    expect(store.getState().activeCelebration).toMatchObject({ kind: 'daily-streak', payload: { streak: 5 } })
    store.getState().completeActiveCelebration()
    if (!['second completion', 'repeated first response'].includes(scenario.name)) store.setState({ dailyStreakMomentDate: '' })
    seedHabitState([makeHabit({ id: 'habit-1', isBadHabit: scenario.bad ?? false })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: scenario.name === 'milestone' ? 6 : 5 })
    const nextLog = { habitId: 'habit-1', date: scenario.date, intent: scenario.intent ?? 'log' as const }
    const nextContext = await mutation.onMutate?.(nextLog)
    mutation.onSuccess?.({ logId: 'next-log', isFirstCompletionToday: scenario.first, previousStreak: scenario.name === 'milestone' ? 6 : 5, currentStreak: scenario.streak }, nextLog, nextContext)
    expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.name === 'milestone' ? 'streak' : null)
    expect(store.getState().queuedCelebrations).toEqual([])
    mocks.useRealUIStore = false
  })
})


describe('daily streak moment after bulk logging', () => {
  it('uses the response after a confirmed bulk completion', async () => {
    const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const store = actual.useUIStore
    mocks.useRealUIStore = true
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    seedHabitState([makeHabit({ id: 'habit-1' })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4 })
    const invalidate = mocks.queryClient.invalidateQueries.mockImplementation((filters) => {
      if (JSON.stringify(filters?.queryKey) === JSON.stringify(profileKeys.all)) mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 5 })
      return Promise.resolve()
    })
    const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
    const items = [{ habitId: 'habit-1' }]
    const context = await mutation.onMutate?.(items)
    mocks.runQueuedMutation.mockResolvedValueOnce({ previousStreak: 4, currentStreak: 5, results: [{ index: 0, status: 'Success', habitId: 'habit-1', logId: 'confirmed-log', error: null }] })
    await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(items), items, context))
    expect(store.getState().activeCelebration).toMatchObject({ kind: 'daily-streak', payload: { streak: 5 } })
    invalidate.mockImplementation(async () => {})
    mocks.useRealUIStore = false
  })
})


it('keeps a bulk completion confirmed across midnight out of the next day receipt', async () => {
  const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  const store = actual.useUIStore
  mocks.useRealUIStore = true
  store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  seedHabitState([makeHabit({ id: 'habit-1' })])
  mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4 })
  vi.setSystemTime(new Date(2026, 5, 15, 23, 59))
  let refreshedStreak = 5
  mocks.queryClient.invalidateQueries.mockImplementation((filters) => {
    if (JSON.stringify(filters?.queryKey) === JSON.stringify(profileKeys.all)) mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: refreshedStreak })
    return Promise.resolve()
  })
  const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
  const items = [{ habitId: 'habit-1' }]
  const response = { previousStreak: 4, currentStreak: 5, results: [{ index: 0, status: 'Success', habitId: 'habit-1', logId: 'confirmed-log', error: null }] }
  try {
    const context = await mutation.onMutate?.(items)
    vi.setSystemTime(new Date(2026, 5, 16, 0, 1))
    mocks.runQueuedMutation.mockResolvedValueOnce(response)
    await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(items), items, context))
    expect(store.getState().activeCelebration).toBeNull()
    expect(store.getState().dailyStreakMomentDate).toBe('')
    refreshedStreak = 6
    response.previousStreak = 5
    response.currentStreak = 6
    const nextContext = await mutation.onMutate?.(items)
    mocks.runQueuedMutation.mockResolvedValueOnce(response)
    await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(items), items, nextContext))
    expect(store.getState().activeCelebration).toMatchObject({ kind: 'daily-streak', payload: { streak: 6 } })
  } finally {
    mocks.queryClient.invalidateQueries.mockImplementation(async () => {})
    mocks.useRealUIStore = false
    vi.useRealTimers()
  }
})


it.each([5, 7])('shows the streak extension to %i after an earlier slip', async (streak) => {
  const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  const store = actual.useUIStore
  mocks.useRealUIStore = true
  store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  seedHabitState([makeHabit({ id: 'avoid', isBadHabit: true }), makeHabit({ id: 'build' })])
  mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: streak - 1 })
  const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
  const slip = { habitId: 'avoid', intent: 'log' as const }
  const slipContext = await mutation.onMutate?.(slip)
  mutation.onSuccess?.({ logId: 'slip-log', isFirstCompletionToday: false, previousStreak: streak - 1, currentStreak: streak - 1 }, slip, slipContext)
  expect(store.getState().activeCelebration).toBeNull()
  const completion = { habitId: 'build', intent: 'log' as const }
  const completionContext = await mutation.onMutate?.(completion)
  mutation.onSuccess?.({ logId: 'positive-log', isFirstCompletionToday: false, previousStreak: streak - 1, currentStreak: streak }, completion, completionContext)
  expect(store.getState().activeCelebration).toMatchObject({ kind: streak === 7 ? 'streak' : 'daily-streak', payload: { streak } })
  expect(store.getState().queuedCelebrations).toEqual([])
  mocks.useRealUIStore = false
})


describe('account calendar streak regressions', () => {
  const scenarios = [
    { name: 'explicit account day', date: '2026-06-15', expected: true },
    { name: 'implicit account day', expected: true },
    { name: 'past account day', date: '2026-06-14', expected: false },
    { name: 'account midnight', after: '2026-06-16T03:01:00Z', expected: false },
    { name: 'device midnight within the account day', before: '2026-06-15T23:59:00Z', after: '2026-06-16T00:01:00Z', expected: true },
  ]
  it.each(scenarios.flatMap((scenario) => [5, 7].map((streak) => ({ ...scenario, streak }))))('uses the account calendar for single logging: $name, streak $streak', async (scenario) => {
    vi.setSystemTime(new Date(scenario.before ?? '2026-06-16T01:00:00Z'))
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    mocks.useRealUIStore = true
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    seedHabitState([makeHabit()])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: scenario.streak - 1, timeZone: 'America/Sao_Paulo' })
    const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
    const variables = { habitId: 'habit-1', date: scenario.date, intent: 'log' as const }
    try {
      const context = await mutation.onMutate?.(variables)
      if (scenario.after) vi.setSystemTime(new Date(scenario.after))
      mutation.onSuccess?.({ logId: 'confirmed-log', previousStreak: scenario.streak - 1, currentStreak: scenario.streak, isFirstCompletionToday: true }, variables, context)
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected ? (scenario.streak === 7 ? 'streak' : 'daily-streak') : null)
      expect(store.getState().dailyStreakMomentDate).toBe(scenario.expected ? '2026-06-15' : '')
    } finally {
      mocks.useRealUIStore = false
      vi.useRealTimers()
    }
  })

  it.each(scenarios)('uses the account calendar for bulk logging: $name', async (scenario) => {
    vi.setSystemTime(new Date(scenario.before ?? '2026-06-16T01:00:00Z'))
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    mocks.useRealUIStore = true
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    seedHabitState([makeHabit()])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4, timeZone: 'America/Sao_Paulo' })
    let profileRefresh = Promise.resolve()
    mocks.queryClient.invalidateQueries.mockImplementation((filters) => {
      if (JSON.stringify(filters?.queryKey) !== JSON.stringify(profileKeys.all)) return Promise.resolve()
      profileRefresh = Promise.resolve().then(() => {
        if (scenario.after) vi.setSystemTime(new Date(scenario.after))
        mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 5, timeZone: 'America/Sao_Paulo' })
      })
      return profileRefresh
    })
    const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string; date?: string }[], unknown>
    const variables = [{ habitId: 'habit-1', date: scenario.date }]
    try {
      const context = await mutation.onMutate?.(variables)
      mocks.runQueuedMutation.mockResolvedValueOnce({ previousStreak: 4, currentStreak: 5, results: [{ index: 0, status: 'Success', habitId: 'habit-1', logId: 'confirmed-log', error: null }] })
      await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(variables), variables, context))
      await profileRefresh
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected ? 'daily-streak' : null)
      expect(store.getState().dailyStreakMomentDate).toBe(scenario.expected ? '2026-06-15' : '')
    } finally {
      mocks.queryClient.invalidateQueries.mockImplementation(async () => {})
      mocks.useRealUIStore = false
      vi.useRealTimers()
    }
  })
})


describe('bulk streak and all-done ordering regressions', () => {
  it.each([
    { streak: 5, existing: false },
    { streak: 7, existing: false },
    { streak: 5, existing: true },
  ])('orders streak $streak before all-done and preserves existing=$existing', async ({ streak, existing }) => {
    vi.setSystemTime(new Date('2026-06-16T01:00:00Z'))
    const today = '2026-06-16'
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    mocks.useRealUIStore = true
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '', allDoneCelebratedDate: '' })
    if (existing) store.getState().enqueueCelebration('goal-completed', { name: 'Distance', count: 5, unit: 'km' })
    const previousActive = store.getState().activeCelebration
    seedHabitState([])
    mocks.queryClient.setQueryData(habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true }), [makeHabit({ dueDate: today, scheduledDates: [today] })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: streak - 1, timeZone: 'UTC' })
    mocks.queryClient.invalidateQueries.mockImplementation((filters) => {
      if (JSON.stringify(filters?.queryKey) === JSON.stringify(profileKeys.all)) mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: streak, timeZone: 'UTC' })
      return Promise.resolve()
    })
    const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
    const variables = [{ habitId: 'habit-1' }]
    try {
      const context = await mutation.onMutate?.(variables)
      mocks.runQueuedMutation.mockResolvedValueOnce({ previousStreak: streak - 1, currentStreak: streak, results: [{ index: 0, status: 'Success', habitId: 'habit-1', logId: 'confirmed-log', error: null }] })
      await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(variables), variables, context))
      if (existing) {
        expect(store.getState().activeCelebration).toEqual(previousActive)
        expect(store.getState().queuedCelebrations.map((item) => item.kind)).toEqual(['all-done'])
        store.getState().completeActiveCelebration()
      }
      const active = store.getState().activeCelebration!
      expect(active.kind).toBe(streak === 7 ? 'streak' : 'all-done')
      expect(store.getState().queuedCelebrations.map((item) => item.kind)).toEqual(streak === 7 ? ['all-done'] : [])
      if (active.kind === 'streak') store.getState().completeActiveCelebration(active.id)
      expect(store.getState().activeCelebration?.kind).toBe('all-done')
    } finally {
      mocks.queryClient.invalidateQueries.mockImplementation(async () => {})
      mocks.useRealUIStore = false
      vi.useRealTimers()
    }
  })
})


describe('bulk no-op streak eligibility', () => {
  it.each([5, 7].flatMap((streak) => [false, true].map((created) => ({ streak, created }))))(
    'keeps streak $streak feedback and its receipt tied to a created log: $created',
    async ({ streak, created }) => {
      const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
      mocks.useRealUIStore = true
      store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '', allDoneCelebratedDate: '' })
      const today = formatAPIDate(new Date())
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
      const todayKey = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
      const scheduledHabits = [makeHabit({ dueDate: today, scheduledDates: [today] })]
      client.setQueryData(todayKey, scheduledHabits)
      const habitObserver = new QueryObserver(client, {
        queryKey: todayKey, staleTime: Infinity, queryFn: () => Promise.resolve(scheduledHabits),
      })
      const unsubscribeHabits = habitObserver.subscribe(() => {})
      client.setQueryData(profileKeys.detail(), { currentStreak: streak - 1 })
      const observer = new QueryObserver(client, {
        queryKey: profileKeys.detail(), staleTime: Infinity,
        queryFn: () => Promise.resolve({ currentStreak: streak }),
      })
      const unsubscribe = observer.subscribe(() => {})
      mocks.useQueryClient.mockReturnValueOnce(client as unknown as typeof mocks.queryClient)
      mocks.runQueuedMutation.mockResolvedValueOnce({ previousStreak: created ? streak - 1 : streak, currentStreak: streak, results: [{
        index: 0, status: 'Success', habitId: 'habit-1', logId: created ? 'confirmed-log' : null,
        error: null,
      }] })
      const mutation = useBulkLogHabits() as unknown as MutationConfig<BulkLogOutcome, { habitId: string }[], unknown>
      const variables = [{ habitId: 'habit-1' }]
      try {
        const context = await mutation.onMutate?.(variables)
        const response = await mutation.mutationFn(variables)
        await Promise.resolve(mutation.onSuccess?.(response, variables, context))
        await vi.waitFor(() => {
          expect(client.getQueryData(profileKeys.detail())).toEqual({ currentStreak: streak })
          expect(client.getQueryData<HabitScheduleItem[]>(todayKey)?.[0]?.isCompleted).toBe(true)
          expect(store.getState().activeCelebration?.kind).toBe(created && streak === 7 ? 'streak' : 'all-done')
          expect(store.getState().queuedCelebrations.map((item) => item.kind)).toEqual(created && streak === 7 ? ['all-done'] : [])
          expect(store.getState().dailyStreakMomentDate).toBe(created ? today : '')
          expect(store.getState().allDoneCelebratedDate).toBe(today)
        })
      } finally {
        unsubscribe()
        unsubscribeHabits()
        client.clear()
        mocks.useRealUIStore = false
      }
    },
  )
})


describe('response streak authority', () => {
  const scenarios = [
    { name: 'restart', previousStreak: 0, currentStreak: 1, cached: 2, expected: 'daily-streak' },
    { name: 'normal first log with stale profile', previousStreak: 4, currentStreak: 5, cached: 2, expected: 'daily-streak' },
    { name: 'second log', previousStreak: 5, currentStreak: 5, cached: 4, expected: null },
    { name: 'unchanged streak', previousStreak: 0, currentStreak: 0, cached: 2, expected: null },
    { name: 'missing previous streak', currentStreak: 5, cached: 4, expected: null },
    { name: 'null previous streak replay', previousStreak: null, currentStreak: 1, cached: 2, expected: null },
    { name: 'milestone', previousStreak: 6, currentStreak: 7, cached: 2, expected: 'streak' },
    { name: 'slip', previousStreak: 4, currentStreak: 5, cached: 2, bad: true, expected: null },
  ]

  it.each(scenarios)('uses the single response for $name', async (scenario) => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    mocks.useRealUIStore = true
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    seedHabitState([makeHabit({ isBadHabit: scenario.bad ?? false })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: scenario.cached })
    mocks.runQueuedMutation.mockResolvedValueOnce({ logId: 'confirmed-log', isFirstCompletionToday: true, previousStreak: scenario.previousStreak, currentStreak: scenario.currentStreak })
    const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
    const variables = { habitId: 'habit-1', intent: 'log' as const }
    try {
      const context = await mutation.onMutate?.(variables)
      const response = await mutation.mutationFn(variables)
      await Promise.resolve(mutation.onSuccess?.(response, variables, context))
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected)
      if (scenario.expected) expect(store.getState().activeCelebration?.payload).toEqual({ streak: scenario.currentStreak })
    } finally {
      mocks.useRealUIStore = false
    }
  })

  it.each([
    ...scenarios,
    { name: 'null current streak replay', previousStreak: 0, currentStreak: null, cached: 2, bad: false, expected: null },
    { name: 'null transition replay', previousStreak: null, currentStreak: null, cached: 2, bad: false, expected: null },
    { name: 'missing current streak', previousStreak: 4, currentStreak: undefined, cached: 4, bad: false, expected: null },
  ])('uses the bulk response for $name', async (scenario) => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    mocks.useRealUIStore = true
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    seedHabitState([makeHabit({ isBadHabit: scenario.bad ?? false })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: scenario.cached })
    mocks.runQueuedMutation.mockResolvedValueOnce({ previousStreak: scenario.previousStreak, currentStreak: scenario.currentStreak, results: [{ index: 0, status: 'Success', habitId: 'habit-1', logId: 'confirmed-log', error: null }] })
    const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
    const variables = [{ habitId: 'habit-1' }]
    try {
      const context = await mutation.onMutate?.(variables)
      const response = await mutation.mutationFn(variables)
      await Promise.resolve(mutation.onSuccess?.(response, variables, context))
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected)
      if (scenario.expected) expect(store.getState().activeCelebration?.payload).toEqual({ streak: scenario.currentStreak })
    } finally {
      mocks.useRealUIStore = false
    }
  })
})


describe('bulk response chunk streak transitions', () => {
  it.each([
    { name: 'extension in first chunk', firstPrevious: 0, firstCurrent: 1, secondPrevious: 1, secondCurrent: 1, badFirst: false, expected: true },
    { name: 'extension in second chunk', firstPrevious: 0, firstCurrent: 0, secondPrevious: 0, secondCurrent: 1, badFirst: false, expected: true },
    { name: 'extension reversed by a later slip', firstPrevious: 4, firstCurrent: 5, secondPrevious: 5, secondCurrent: 4, badFirst: false, expected: false },
    { name: 'only slips in the moving chunk', firstPrevious: 0, firstCurrent: 1, secondPrevious: 1, secondCurrent: 1, badFirst: true, expected: false },
  ])('keeps response fields with their matching results: $name', async (scenario) => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    const habits = Array.from({ length: 101 }, (_, index) => makeHabit({ id: `habit-${index}`, isBadHabit: index < 100 ? scenario.badFirst : scenario.secondCurrent < scenario.secondPrevious }))
    const items = habits.map(({ id }) => ({ habitId: id }))
    const responses = [items.slice(0, 100), items.slice(100)].map((chunk, index) => ({
      previousStreak: index === 0 ? scenario.firstPrevious : scenario.secondPrevious,
      currentStreak: index === 0 ? scenario.firstCurrent : scenario.secondCurrent,
      results: chunk.map((item, itemIndex) => ({ index: itemIndex, status: 'Success' as const, habitId: item.habitId, logId: `log-${item.habitId}`, error: null })),
    }))
    mocks.useRealUIStore = true
    seedHabitState(habits)
    mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 2 })
    for (const response of responses) mocks.runQueuedMutation.mockResolvedValueOnce(response)
    const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
    try {
      const context = await mutation.onMutate?.(items)
      await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(items), items, context))
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected ? 'daily-streak' : null)
      if (scenario.expected) expect(store.getState().activeCelebration?.payload).toEqual({ streak: 1 })
      expect(store.getState().queuedCelebrations).toEqual([])
      expect(store.getState().dailyStreakMomentDate).toBe(scenario.expected ? formatAPIDate(new Date()) : '')
    } finally {
      mocks.useRealUIStore = false
    }
  })
})


it('waits for the profile before showing bulk streak feedback', async () => {
  const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  mocks.useRealUIStore = true
  store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  seedHabitState([makeHabit()])
  mocks.runQueuedMutation.mockResolvedValueOnce({ previousStreak: 4, currentStreak: 5, results: [{ index: 0, status: 'Success', habitId: 'habit-1', logId: 'confirmed-log', error: null }] })
  const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
  const variables = [{ habitId: 'habit-1' }]
  try {
    const context = await mutation.onMutate?.(variables)
    await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(variables), variables, context))
    expect(store.getState().activeCelebration).toBeNull()
    expect(store.getState().dailyStreakMomentDate).toBe('')
  } finally {
    mocks.useRealUIStore = false
  }
})

it('does not attribute another bulk log extension to a cached no-op habit', async () => {
  const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  mocks.useRealUIStore = true
  store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  seedHabitState([makeHabit()])
  mocks.queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4 })
  mocks.runQueuedMutation.mockResolvedValueOnce({ previousStreak: 4, currentStreak: 5, results: [
    { index: 0, status: 'Success', habitId: 'habit-1', logId: null, error: null },
    { index: 1, status: 'Success', habitId: 'uncached', logId: 'confirmed-log', error: null },
  ] })
  const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
  const variables = [{ habitId: 'habit-1' }, { habitId: 'uncached' }]
  try {
    const context = await mutation.onMutate?.(variables)
    await Promise.resolve(mutation.onSuccess?.(await mutation.mutationFn(variables), variables, context))
    expect(store.getState().activeCelebration).toBeNull()
    expect(store.getState().dailyStreakMomentDate).toBe('')
  } finally {
    mocks.useRealUIStore = false
  }
})

describe('useBulkMoveHabitParent', () => {
  it('sends three selected habits in one queued API execution', async () => {
    const request = { habitIds: [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ], parentId: null }
    const response = { results: request.habitIds.map((habitId, index) => ({ index, habitId, status: 'Success' as const })) }
    mocks.online = true
    fetchMock.mockResolvedValueOnce(Response.json(response))
    const mutation = useBulkMoveHabitParent() as unknown as MutationConfig<unknown, typeof request, unknown>
    expect(await mutation.mutationFn(request)).toEqual(response)
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${API_BASE}${API.habits.bulkParent}`, expect.objectContaining({ method: 'POST', body: JSON.stringify(request) }))
    mutation.onSuccess?.(response, request, undefined)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.all })
  })
})


describe('API-owned bad parent slips', () => {
  beforeEach(() => {
    mocks.runQueuedMutation.mockClear()
    mocks.buildQueuedMutation.mockClear()
    mocks.queryClient.invalidateQueries.mockClear()
  })
  it.each([
    { name: 'first child', childId: 'first', intent: 'log' as const, before: 0, after: 0 },
    { name: 'last child', childId: 'second', intent: 'log' as const, before: 0, after: 1 },
    { name: 'undo child', childId: 'first', intent: 'unlog' as const, before: 1, after: 0 },
  ])('refreshes parent reads after $name without queuing a parent write', async (scenario) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    const date = '2026-09-12'
    const parentLog = { id: 'parent-slip', date, value: 1, createdAtUtc: '2026-09-12T12:00:00Z' }
    client.setQueryData(habitKeys.list({ dateFrom: date, dateTo: date }), [makeHabit({
      id: 'parent', isBadHabit: true, isLoggedInRange: scenario.before > 0,
      children: ['first', 'second'].map((id) => {
        const slipped = scenario.intent === 'unlog' || (scenario.name === 'last child' && id === 'first')
        return makeChild({ id, isBadHabit: true, isLoggedInRange: slipped,
          instances: [{ date, status: slipped ? 'Completed' : 'Pending', logId: slipped ? `slip:${id}` : null }],
        })
      }),
    })])
    const readParentLogs = vi.fn(() => Promise.resolve(scenario.after ? [parentLog] : []))
    const observer = new QueryObserver(client, {
      queryKey: habitKeys.logs('parent'), queryFn: readParentLogs,
      initialData: scenario.before ? [parentLog] : [], staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    const parentKeys = [habitKeys.detail('parent'), habitKeys.fullDetail('parent'), habitKeys.metrics('parent'), profileKeys.detail(), gamificationKeys.profile()]
    for (const key of parentKeys) client.setQueryData(key, {})
    mocks.useQueryClient.mockReturnValueOnce(client as unknown as typeof mocks.queryClient)
    const mutation = useLogHabit() as unknown as MutationConfig<LogHabitResponse, LogHabitVariables, unknown>
    const variables = { habitId: scenario.childId, date, intent: scenario.intent }
    const response = { logId: 'child-log', isFirstCompletionToday: false, currentStreak: 0 }
    mocks.online = true
    fetchMock.mockResolvedValueOnce(Response.json(response))
    try {
      const context = await mutation.onMutate?.(variables)
      const result = await mutation.mutationFn(variables)
      mutation.onSettled?.(result, null, variables, context)
      await vi.waitFor(() => {
        expect(readParentLogs).toHaveBeenCalledTimes(1)
        expect(client.getQueryData(habitKeys.logs('parent'))).toEqual(scenario.after ? [parentLog] : [])
      })
      for (const key of parentKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${API_BASE}${API.habits.log(scenario.childId)}`, expect.anything())
      expect(queuedMutations()).toEqual([])
    } finally {
      unsubscribe()
      client.clear()
    }
  })

  it('keeps queued child slips pending server reconciliation and pins their occurrence date', async () => {
    seedHabitState([makeHabit({ id: 'parent', isBadHabit: true, children: [makeChild({ id: 'first', isBadHabit: true }), makeChild({ id: 'second', isBadHabit: true })] })])
    mocks.queryClient.setQueryData(profileKeys.detail(), { timeZone: 'Pacific/Kiritimati' })
    vi.setSystemTime(new Date('2026-09-12T23:00:00Z'))
    const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
    for (const habitId of ['first', 'second']) {
      const variables = { habitId, intent: 'log' as const }
      const context = await mutation.onMutate?.(variables)
      const result = await mutation.mutationFn(variables)
      mutation.onSuccess?.(result, variables, context)
      mutation.onSettled?.(result, null, variables, context)
    }
    expect(getHabitList()[0]?.isLoggedInRange).toBe(false)
    expect(queuedMutations()).toEqual([expect.objectContaining({ payload: { date: '2026-09-13' }, targetEntityId: 'first' }), expect.objectContaining({ payload: { date: '2026-09-13' }, targetEntityId: 'second' })])
    expect(mocks.queryClient.invalidateQueries).not.toHaveBeenCalledWith({ queryKey: habitKeys.details() })
  })

  it('refreshes parent reads after confirmed bulk logs and pins undated queued items', async () => {
    seedHabitState([])
    mocks.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
    const variables = [{ habitId: 'first' }, { habitId: 'second' }]
    const context = await mutation.onMutate?.(variables)
    mocks.online = true
    fetchMock.mockResolvedValueOnce(Response.json({ results: variables.map(({ habitId }, index) => ({ index, habitId, status: 'Success', logId: 'child-log', error: null })) }))
    const result = await mutation.mutationFn(variables)
    mutation.onSettled?.(result, null, variables, context)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.details() })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.fullDetails() })
    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE}${API.habits.bulkLog}`, expect.objectContaining({ body: JSON.stringify({ items: variables.map((item) => ({ ...item, date: '2026-09-12' })) }) }))
  })
})

describe('mobile log request account day', () => {
  let client: QueryClient

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    mocks.useQueryClient.mockReturnValue(client as unknown as typeof mocks.queryClient)
    mocks.runQueuedMutation.mockClear()
    fetchMock.mockReset()
    vi.setSystemTime(new Date('2026-09-12T23:00:00Z'))
    vi.stubEnv('TZ', 'Pacific/Kiritimati')
    expect(getAccountDay(new Date())).toBe('2026-09-13')
  })

  afterEach(() => {
    client.clear()
    mocks.useQueryClient.mockReturnValue(mocks.queryClient)
    vi.unstubAllEnvs()
    onlineManager.setOnline(true)
  })

  it.each(['log', 'unlog', 'bulk log', 'bulk skip'] as const)('keeps a saved sibling log when the undated %s of the other sub-habit fails later', async (operation) => {
    const today = '2026-09-12'
    const key = habitKeys.list({ dateFrom: today, dateTo: today })
    const child = (id: string, done: boolean) => createMockHabitScheduleChild({ id, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, scheduledDates: [today],
      isCompleted: done, isLoggedInRange: done, instances: [{ date: today, status: done ? 'Completed' : 'Pending', logId: done ? 'log-a' : null }] })
    const before = [createMockHabitScheduleItem({ id: 'parent', dueDate: today, scheduledDates: [today], hasSubHabits: true, children: [child('a', operation === 'unlog'), child('b', false)] })]
    client.setQueryData(key, before)
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    mocks.online = true
    let failA: (() => void) | undefined
    fetchMock.mockImplementation((url: string) => url.endsWith(API.habits.log('b'))
      ? Promise.resolve(Response.json({ logId: 'log-b', isFirstCompletionToday: false, currentStreak: 1 }))
      : new Promise((resolve) => { failA = () => resolve(Response.json({ error: 'A failed' }, { status: 400 })) }))
    const send = (write: unknown, input: unknown) => new MutationObserver(client, write as MutationConfig<unknown, unknown, unknown>).mutate(input)
    const log = useLogHabit()
    const [write, input] = {
      log: [log, { habitId: 'a', intent: 'log' }], unlog: [log, { habitId: 'a', intent: 'unlog' }],
      'bulk log': [useBulkLogHabits(), [{ habitId: 'a' }]], 'bulk skip': [useBulkSkipHabits(), [{ habitId: 'a' }]],
    }[operation]

    const pendingA = send(write, input).then(() => 'settled', () => 'rejected')
    await vi.waitFor(() => expect(failA).toBeTypeOf('function'))
    await send(log, { habitId: 'b', intent: 'log' })
    failA?.()
    expect(await pendingA).toBe(operation.startsWith('bulk') ? 'settled' : 'rejected')

    const list = client.getQueryData<HabitScheduleItem[]>(key)!
    expect(list[0]?.children[0]).toEqual(before[0]?.children[0])
    expect(list[0]?.children[1]).toMatchObject({ isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
    expect(normalizeHabits(list).get('b')?.isCompleted).toBe(true)
    expect(useAppToastStore.getState().queue).toEqual([])
    expect(getModalError(useAppToastStore.getState()) !== undefined).toBe(!operation.startsWith('bulk'))
  })

  describe('failed delete of one sub-habit', () => {
    const today = '2026-09-12'
    const key = habitKeys.list({ dateFrom: today, dateTo: today })
    const child = (id: string) => createMockHabitScheduleChild({ id, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, scheduledDates: [today],
      instances: [{ date: today, status: 'Pending', logId: null }] })
    const parent = () => createMockHabitScheduleItem({ id: 'parent', dueDate: today, scheduledDates: [today], hasSubHabits: true, children: [child('a'), child('b')] })
    const send = (write: unknown, input: unknown) => new MutationObserver(client, write as MutationConfig<unknown, unknown, unknown>).mutate(input)
    const holdDeleteOfA = () => {
      const held: { fail?: () => void } = {}
      mocks.online = true
      fetchMock.mockImplementation((url: string) => url.endsWith(API.habits.log('b'))
        ? Promise.resolve(Response.json({ logId: 'log-b', isFirstCompletionToday: false, currentStreak: 1 }))
        : new Promise((resolve) => { held.fail = () => resolve(Response.json({ error: 'A failed' }, { status: 400 })) }))
      return held
    }

    it('keeps a saved sibling log and puts back only the deleted sub-habit', async () => {
      const before = [parent()]
      const detailKey = habitKeys.detail('parent')
      client.setQueryData(key, before)
      client.setQueryData(detailKey, makeDetail({ id: 'parent', children: before[0]!.children }))
      client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
      const held = holdDeleteOfA()

      const pendingA = send(useDeleteHabit(), 'a').then(() => 'settled', () => 'rejected')
      await vi.waitFor(() => expect(held.fail).toBeTypeOf('function'))
      expect(client.getQueryData<HabitScheduleItem[]>(key)![0]?.children.map((row) => row.id)).toEqual(['b'])
      await send(useLogHabit(), { habitId: 'b', intent: 'log' })
      held.fail?.()
      expect(await pendingA).toBe('rejected')

      const list = client.getQueryData<HabitScheduleItem[]>(key)!
      expect(list[0]?.children[0]).toEqual(before[0]?.children[0])
      expect(list[0]?.children[1]).toMatchObject({ id: 'b', isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
      expect(normalizeHabits(list).get('b')?.isCompleted).toBe(true)
      expect(client.getQueryData<HabitDetail>(detailKey)?.children.map((row) => row.id)).toEqual(['a', 'b'])
    })

    it('keeps a sibling log when the undo takes a queued delete back', async () => {
      client.setQueryData(key, [parent()])
      client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))

      await send(useDeleteHabit(), 'a')
      expect(queuedMutations()).toHaveLength(1)
      await send(useLogHabit(), { habitId: 'b', intent: 'log' })
      useAppToastStore.getState().triggerAction()

      await vi.waitFor(() => expect(client.getQueryData<HabitScheduleItem[]>(key)![0]?.children.map((row) => [row.id, row.isCompleted])).toEqual([['a', false], ['b', true]]))
    })

    it('keeps a newer write of a detail cache', async () => {
      const detailKey = habitKeys.detail('parent')
      client.setQueryData(key, [parent()])
      client.setQueryData(detailKey, makeDetail({ id: 'parent', children: parent().children }))
      const held = holdDeleteOfA()

      const pendingA = send(useDeleteHabit(), 'a').then(() => 'settled', () => 'rejected')
      await vi.waitFor(() => expect(held.fail).toBeTypeOf('function'))
      client.setQueryData(detailKey, { ...client.getQueryData<HabitDetail>(detailKey)!, title: 'Renamed meanwhile' })
      held.fail?.()
      expect(await pendingA).toBe('rejected')

      expect(client.getQueryData<HabitDetail>(detailKey)?.title).toBe('Renamed meanwhile')
    })
  })

  it.each(['skip', 'edit', 'checklist'] as const)('keeps a saved log of the other sub-habit when the %s of a sub-habit fails later', async (operation) => {
    const today = '2026-09-12'
    const key = habitKeys.list({ dateFrom: today, dateTo: today })
    const child = (id: string) => createMockHabitScheduleChild({ id, title: `Habit ${id}`, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, scheduledDates: [today],
      instances: [{ date: today, status: 'Pending', logId: null }] })
    const before = [createMockHabitScheduleItem({ id: 'parent', dueDate: today, scheduledDates: [today], hasSubHabits: true, children: [child('a'), child('b')] })]
    client.setQueryData(key, before)
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    mocks.online = true
    let failA: (() => void) | undefined
    fetchMock.mockImplementation((url: string) => url.endsWith(API.habits.log('b'))
      ? Promise.resolve(Response.json({ logId: 'log-b', isFirstCompletionToday: false, currentStreak: 1 }))
      : new Promise((resolve) => { failA = () => resolve(Response.json({ error: 'A failed' }, { status: 400 })) }))
    const send = (write: unknown, input: unknown) => new MutationObserver(client, write as MutationConfig<unknown, unknown, unknown>).mutate(input)
    const [write, input] = {
      skip: [useSkipHabit(), { habitId: 'a' }],
      edit: [useUpdateHabit(), { habitId: 'a', data: { title: 'Edited a', isBadHabit: false } }],
      checklist: [useUpdateChecklist(), { habitId: 'a', items: [{ text: 'Step', isChecked: false }] }],
    }[operation]

    const pendingA = send(write, input).then(() => 'settled', () => 'rejected')
    await vi.waitFor(() => expect(failA).toBeTypeOf('function'))
    await send(useLogHabit(), { habitId: 'b', intent: 'log' })
    failA?.()
    expect(await pendingA).toBe('rejected')

    const list = client.getQueryData<HabitScheduleItem[]>(key)!
    expect(list[0]?.children[0]).toEqual(before[0]?.children[0])
    expect(list[0]?.children[1]).toMatchObject({ isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
    expect(normalizeHabits(list).get('b')?.isCompleted).toBe(true)
    if (operation === 'skip') expect(getModalError(useAppToastStore.getState())).toBeDefined()
  })

  it('restores the whole list when a failed edit changed the parent', async () => {
    const key = habitKeys.list({})
    const before = [createMockHabitScheduleItem({ id: 'parent', children: [] }), createMockHabitScheduleItem({ id: 'a' })]
    client.setQueryData(key, before)
    mocks.online = true
    fetchMock.mockResolvedValue(Response.json({ error: 'Move failed' }, { status: 400 }))

    await expect(new MutationObserver(client, useUpdateHabit() as unknown as MutationConfig<unknown, unknown, unknown>)
      .mutate({ habitId: 'a', data: { title: 'Habit', isBadHabit: false, parentId: 'parent' } })).rejects.toBeDefined()
    expect(client.getQueryData(key)).toEqual(before)
  })

  it.each(['single', 'bulk'] as const)('resolves an uncached profile before pinning an undated %s log', async (mode) => {
    expect(client.getQueryData(profileKeys.detail())).toBeUndefined()
    fetchMock.mockResolvedValueOnce(Response.json(createMockProfile({ timeZone: 'UTC' })))
    const explicitDate = '2026-09-10'
    if (mode === 'single') {
      const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
      await mutation.mutationFn({ habitId: 'habit-1', intent: 'log' })
    } else {
      const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string; date?: string }[], unknown>
      await mutation.mutationFn([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: explicitDate }])
    }
    expect(queuedMutations()).toEqual([expect.objectContaining({ payload: mode === 'single' ? { date: '2026-09-12' } : { items: [{ habitId: 'habit-1', date: '2026-09-12' }, { habitId: 'habit-2', date: explicitDate }] } })])
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${API_BASE}${API.profile.get}`, expect.anything())
    expect(client.getQueryData(profileKeys.detail())).toMatchObject({ timeZone: 'UTC' })
  })

  it.each(['single', 'bulk'] as const)('omits an unknown account day when the profile cannot resolve for a %s log', async (mode) => {
    const profileError = new TypeError('Network request failed')
    vi.mocked(Sentry.captureException).mockClear()
    fetchMock.mockRejectedValueOnce(profileError)
    if (mode === 'single') {
      const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
      await mutation.mutationFn({ habitId: 'habit-1', intent: 'log' })
    } else {
      const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string; date?: string }[], unknown>
      await mutation.mutationFn([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }])
    }
    const request = queuedMutations()[0]!
    expect(request.payload).toEqual(mode === 'single' ? {}
      : { items: [{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }] })
    if (mode === 'single') expect(request.dedupeKey).toBe('habit-toggle:habit-1:2026-09-13')
    expect(JSON.stringify(request.payload)).not.toContain('2026-09-13')
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${API_BASE}${API.profile.get}`, expect.anything())
    expect(Sentry.captureException).toHaveBeenCalledExactlyOnceWith(profileError)
  })

  it.each([
    { mode: 'single', profileOutcome: 'resolves' },
    { mode: 'bulk', profileOutcome: 'resolves' },
    { mode: 'single', profileOutcome: 'rejects' },
    { mode: 'bulk', profileOutcome: 'rejects' },
  ] as const)('stops an undated $mode log when its originating account changes before the profile $profileOutcome', async ({ mode, profileOutcome }) => {
    setAccountId('account-a')
    const profileA = createMockProfile({ timeZone: 'UTC' })
    const profileB = createMockProfile({ timeZone: 'Pacific/Kiritimati' })
    let settleProfile: (() => void) | undefined
    fetchMock.mockImplementationOnce(() => new Promise((resolve, reject) => {
      settleProfile = () => profileOutcome === 'resolves'
        ? resolve(Response.json(profileA)) : reject(new TypeError('Network request failed'))
    }))
    const key = habitKeys.list({})
    client.setQueryData(key, [makeHabit({ id: 'habit-1' })])
    const accountBHabits = [makeHabit({ id: 'account-b-habit' })]
    mocks.showError.mockClear()
    mocks.showInfo.mockClear()
    mocks.useRealQueryHooks = true
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    let singleLog!: ReturnType<typeof useLogHabit>
    let bulkLog!: ReturnType<typeof useBulkLogHabits>
    function Probe() {
      singleLog = useLogHabit()
      bulkLog = useBulkLogHabits()
      return null
    }
    let renderer: { unmount: () => void } | undefined
    let pending: Promise<unknown> | undefined
    try {
      await TestRenderer.act(() => {
        renderer = TestRenderer.create(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)))
      })
      await TestRenderer.act(() => {
        pending = (mode === 'single'
          ? singleLog.mutateAsync({ habitId: 'habit-1', intent: 'log' })
          : bulkLog.mutateAsync([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }]))
          .catch((error: unknown) => error)
      })
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${API_BASE}${API.profile.get}`, expect.anything()))
      await TestRenderer.act(async () => {
        advanceAccountGeneration()
        setAccountId(null)
        await resetAccountQueries(client, 'signed-out')
        advanceAccountGeneration()
        setAccountId('account-b')
        await resetAccountQueries(client, 'signed-in')
        client.setQueryData(profileKeys.detail(), profileB)
        client.setQueryData(key, accountBHabits)
      })
      let outcome: unknown
      await TestRenderer.act(async () => {
        settleProfile!()
        outcome = await pending
      })
      expect(client.getQueryData(profileKeys.detail())).toEqual(profileB)
      expect(client.getQueryData(key)).toEqual(accountBHabits)
      expect(queuedMutations()).toEqual([]); expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`${API_BASE}${API.profile.get}`, expect.anything()); expect(useAppToastStore.getState().currentToast).toBeNull()
      expect(outcome).toEqual(new Error('Account changed'))
    } finally {
      await TestRenderer.act(async () => {
        settleProfile?.()
        await pending
        renderer?.unmount()
      })
      mocks.useRealQueryHooks = false
      setAccountId(null)
      vi.unstubAllGlobals()
    }
  })

  it.each(['single', 'bulk'] as const)('keeps the known account day pinned when an offline %s log executes the next day', async (mode) => {
    onlineManager.setOnline(false)
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    if (mode === 'single') {
      const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
      await mutation.mutationFn({ habitId: 'habit-1', intent: 'log' })
    } else {
      const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>
      await mutation.mutationFn([{ habitId: 'habit-1' }])
    }
    expect(fetchMock).not.toHaveBeenCalled()
    const queued = queuedMutations()[0]
    expect(queued).toBeDefined()
    vi.setSystemTime(new Date('2026-09-13T23:00:00Z'))
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'Pacific/Kiritimati' }))
    mocks.online = true; fetchMock.mockResolvedValueOnce(Response.json(mode === 'single' ? { logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 } : { results: [{ index: 0, habitId: 'habit-1', status: 'Success', logId: 'log-1', error: null }] })); await flushQueuedMutations()
    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE}${mode === 'single' ? API.habits.log('habit-1') : API.habits.bulkLog}`, expect.objectContaining({ method: 'POST', body: JSON.stringify(mode === 'single' ? { date: '2026-09-12' } : { items: [{ habitId: 'habit-1', date: '2026-09-12' }] }) }))
    if (mode === 'single') expect(queued!.dedupeKey).toBe('habit-toggle:habit-1:2026-09-12')
  })

  it.each(['single', 'bulk'] as const)('admits an undated %s log to the queue after reconnect with an already-paused profile', async (mode) => {
    client.mount()
    onlineManager.setOnline(false)
    fetchMock.mockImplementation(() => Promise.resolve(Response.json(createMockProfile({ timeZone: 'UTC' }))))
    const profileObserver = new QueryObserver(client, {
      queryKey: profileKeys.detail(),
      queryFn: fetchProfile,
    })
    const unsubscribeProfile = profileObserver.subscribe(() => {})
    const { observer, pending } = mode === 'single' ? (() => {
      const observer = new MutationObserver(client, useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>)
      return { observer, pending: observer.mutate({ habitId: 'habit-1', intent: 'log' }) }
    })() : (() => {
      const observer = new MutationObserver(client, useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string; date?: string }[], unknown>)
      return { observer, pending: observer.mutate([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }]) }
    })()
    const unsubscribeMutation = observer.subscribe(() => {})
    try {
      expect(client.getQueryData(profileKeys.detail())).toBeUndefined()
      expect(profileObserver.getCurrentResult().fetchStatus).toBe('paused')
      await vi.waitFor(() => expect(observer.getCurrentResult().isPaused).toBe(true))
      expect(queuedMutations()).toEqual([]); expect(fetchMock).not.toHaveBeenCalled()

      onlineManager.setOnline(true)

      await vi.waitFor(() => expect(queuedMutations()).toHaveLength(1)); const request = queuedMutations()[0]!
      expect(request.payload).toEqual(mode === 'single' ? {}
        : { items: [{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }] })
      if (mode === 'single') expect(request.dedupeKey).toBe('habit-toggle:habit-1:2026-09-13')
      await pending
      await vi.waitFor(() => expect(profileObserver.getCurrentResult().fetchStatus).toBe('idle'))
      expect(client.getQueryData(profileKeys.detail())).toMatchObject({ timeZone: 'UTC' })
      expect(observer.getCurrentResult().isSuccess).toBe(true)
    } finally {
      unsubscribeMutation()
      unsubscribeProfile()
      client.unmount()
      await client.cancelQueries()
      await pending
    }
  })

  it.each(['single', 'bulk'] as const)('omits an unknown account day without requesting a profile for an offline %s log', async (mode) => {
    onlineManager.setOnline(false)
    if (mode === 'single') {
      const mutation = useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>
      await mutation.mutationFn({ habitId: 'habit-1', intent: 'log' })
    } else {
      const mutation = useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string; date?: string }[], unknown>
      await mutation.mutationFn([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }])
    }
    expect(queuedMutations()).toHaveLength(1); expect(queuedMutations()[0]!.payload).toEqual(mode === 'single' ? {} : { items: [{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }] }); expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['single', 'bulk'] as const)('resolves the account day independently of a fetching profile for an undated %s log', async (mode) => {
    fetchMock.mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(Response.json(createMockProfile({ timeZone: 'UTC' })))
    const profileObserver = new QueryObserver(client, { queryKey: profileKeys.detail(), queryFn: fetchProfile })
    const unsubscribeProfile = profileObserver.subscribe(() => {})
    const pending = mode === 'single'
      ? (useLogHabit() as unknown as MutationConfig<unknown, LogHabitVariables, unknown>)
        .mutationFn({ habitId: 'habit-1', intent: 'log' })
      : (useBulkLogHabits() as unknown as MutationConfig<unknown, { habitId: string }[], unknown>)
        .mutationFn([{ habitId: 'habit-1' }])
    try {
      expect(profileObserver.getCurrentResult().fetchStatus).toBe('fetching')
      await vi.waitFor(() => expect(queuedMutations()).toHaveLength(1))
      await pending
      expect(queuedMutations()[0]).toMatchObject({ payload: mode === 'single' ? { date: '2026-09-12' } : { items: [{ habitId: 'habit-1', date: '2026-09-12' }] } })
      expect(client.getQueryData(profileKeys.detail())).toMatchObject({ timeZone: 'UTC' })
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${API_BASE}${API.profile.get}`, `${API_BASE}${API.profile.get}`])
    } finally {
      unsubscribeProfile()
      await client.cancelQueries()
      await pending
    }
  })
})


describe('pending habit writes across account replacement', () => {
  const logResponse = { logId: 'server-log', isFirstCompletionToday: true, currentStreak: 3 }
  const bulkResponse = { results: [{ index: 0, habitId: 'habit-1', status: 'Success', error: null }] }
  const scenarios = [
    { name: 'log', useWrite: useLogHabit, input: () => ({ habitId: 'habit-1', intent: 'log', date: '2026-09-12' }), response: logResponse },
    { name: 'skip', useWrite: useSkipHabit, input: () => ({ habitId: 'habit-1', date: '2026-09-12' }), response: undefined },
    { name: 'update', useWrite: useUpdateHabit, input: () => ({ habitId: 'habit-1', data: { title: 'Updated', isBadHabit: false } }), response: undefined },
    { name: 'bulk delete', useWrite: useBulkDeleteHabits, input: () => ['habit-1'], response: bulkResponse },
    { name: 'bulk log', useWrite: useBulkLogHabits, input: () => [{ habitId: 'habit-1', date: '2026-09-12' }], response: bulkResponse },
    { name: 'bulk skip', useWrite: useBulkSkipHabits, input: () => [{ habitId: 'habit-1', date: '2026-09-12' }], response: bulkResponse },
    { name: 'create', useWrite: useCreateHabit, input: () => ({ title: 'Created' }), response: { id: 'server-habit' } },
    { name: 'delete', useWrite: useDeleteHabit, input: () => 'habit-1', response: undefined },
    { name: 'restore', useWrite: useRestoreHabit, input: () => 'habit-1', response: undefined },
    { name: 'reorder', useWrite: useReorderHabits, input: () => ({ positions: [{ habitId: 'habit-1', position: 0 }] }), response: undefined },
    { name: 'duplicate', useWrite: useDuplicateHabit, input: () => 'habit-1', response: undefined },
    { name: 'checklist', useWrite: useUpdateChecklist, input: () => ({ habitId: 'habit-1', items: [] }), response: undefined },
    { name: 'sub-habit', useWrite: useCreateSubHabit, input: () => ({ parentId: 'habit-1', data: { title: 'Child' } }), response: undefined },
    { name: 'move parent', useWrite: useMoveHabitParent, input: () => ({ habitId: 'habit-1', data: { parentId: null } }), response: undefined },
    { name: 'bulk create', useWrite: useBulkCreateHabits, input: () => ({ habits: [{ title: 'Created' }] }), response: { results: [] } },
    { name: 'bulk move', useWrite: useBulkMoveHabitParent, input: () => ({ habitIds: ['habit-1'], parentId: null }), response: bulkResponse },
  ]

  it.each(scenarios)('keeps a resolved $name write successful and leaves the replacement cache untouched', async ({ name, useWrite, input, response }) => {
    await settleAfterAccountReplacement(name, useWrite, input(), response, false)
  })

  it.each(scenarios.slice(0, 5))('preserves the real $name caller contract and suppresses stale callbacks after account replacement', async ({ name, useWrite, input, response }) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    setAccountId('account-a')
    client.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1' })])
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    mocks.useRealQueryHooks = true
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    let write!: { mutateAsync: (input: unknown, options: { onSuccess: () => void }) => Promise<unknown> }
    function Probe() { write = useWrite() as typeof write; return null }
    let renderer: { unmount: () => void } | undefined
    let settle!: () => void
    mocks.runQueuedMutation.mockReset()
    mocks.runQueuedMutation.mockImplementationOnce(() => new Promise(resolve => { settle = () => resolve(response) }))
    const completed = vi.fn()
    let pending: Promise<unknown> | undefined
    try {
      await TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(QueryClientProvider, { client }, React.createElement(Probe))) })
      await TestRenderer.act(() => { pending = write.mutateAsync(input(), { onSuccess: completed }).then(value => ({ value }), error => ({ error })) })
      await vi.waitFor(() => expect(settle).toBeTypeOf('function'))
      await TestRenderer.act(async () => {
        advanceAccountGeneration()
        setAccountId(null)
        await resetAccountQueries(client, 'signed-out')
        advanceAccountGeneration()
        setAccountId('account-b')
        await resetAccountQueries(client, 'signed-in')
        client.setQueryData(habitKeys.list({}), [makeHabit({ id: 'account-b-habit' })])
        client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
      })
      const before = client.getQueryCache().getAll().map(query => [query.queryKey, query.state])
      const invalidate = vi.spyOn(client, 'invalidateQueries')
      let outcome: unknown
      await TestRenderer.act(async () => { settle(); outcome = await pending })
      expect(client.getQueryCache().getAll().map(query => [query.queryKey, query.state])).toEqual(before)
      expect(invalidate).not.toHaveBeenCalled()
      expect(completed).not.toHaveBeenCalled()
      if (name === 'update' || name === 'skip') expect(outcome).toEqual({ error: new Error('Account changed') })
      else expect(outcome).toHaveProperty('value')
      if (name === 'log') expect(outcome).toEqual({ value: response })
    } finally {
      await TestRenderer.act(async () => { settle(); await pending; renderer?.unmount() })
      mocks.useRealQueryHooks = false
      setAccountId(null)
      client.clear()
      vi.unstubAllGlobals()
    }
  })

  it.each(scenarios)('keeps a failed $name write out of the replacement cache', async ({ name, useWrite, input, response }) => {
    await settleAfterAccountReplacement(name, useWrite, input(), response, true)
  })

  async function settleAfterAccountReplacement(name: string, createWrite: () => unknown, input: unknown, response: unknown, rejected: boolean) {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false, gcTime: Infinity } } })
    mocks.useQueryClient.mockReturnValue(client as unknown as typeof mocks.queryClient)
    setAccountId('account-a')
    client.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1', title: 'Private account A' })])
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    let settle!: () => void
    const serverError = new Error('Server rejected write')
    mocks.runQueuedMutation.mockReset()
    mocks.runQueuedMutation.mockImplementationOnce(() => new Promise((resolve, reject) => {
      settle = () => rejected ? reject(serverError) : resolve(response)
    }))
    const observer = new MutationObserver(client, createWrite() as MutationConfig<unknown, unknown, unknown>)
    const pending = observer.mutate(input).then(value => ({ value }), error => ({ error }))
    try {
      await vi.waitFor(() => expect(settle).toBeTypeOf('function'))
      advanceAccountGeneration()
      setAccountId(null)
      await resetAccountQueries(client, 'signed-out')
      advanceAccountGeneration()
      setAccountId('account-b')
      await resetAccountQueries(client, 'signed-in')
      const replacement = [makeHabit({ id: 'account-b-habit', title: 'Private account B' })]
      client.setQueryData(habitKeys.list({}), replacement)
      client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'Pacific/Kiritimati' }))
      client.setQueryData(habitKeys.detail('habit-1'), { id: 'habit-1', title: 'Account B detail' })
      const before = client.getQueryCache().getAll().map(query => [query.queryKey, query.state])
      const invalidate = vi.spyOn(client, 'invalidateQueries')
      useAppToastStore.setState({ currentToast: null, queue: [] })
      settle()
      const outcome = await pending
      expect(client.getQueryData(habitKeys.list({}))).toEqual(replacement)
      expect(client.getQueryCache().getAll().map(query => [query.queryKey, query.state])).toEqual(before)
      expect(invalidate).not.toHaveBeenCalled()
      expect(useAppToastStore.getState().currentToast).toBeNull()
      if (!rejected) {
        expect(outcome).toHaveProperty('value')
        if (name === 'log' || name === 'update') expect(outcome).toEqual({ value: response })
        if (name === 'skip') expect(outcome).toEqual({ value: { skipId: '11111111-1111-4111-8111-111111111111', outcome: response } })
        if (name === 'bulk delete' || name === 'bulk log') expect(outcome).toMatchObject({ value: { results: bulkResponse.results } })
      }
    } finally {
      settle()
      await pending
      client.clear()
      mocks.useQueryClient.mockReturnValue(mocks.queryClient)
      setAccountId(null)
    }
  }
})


it('stops later bulk delete requests after account replacement while returning completed writes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  mocks.useQueryClient.mockReturnValue(client as unknown as typeof mocks.queryClient)
  setAccountId('account-a')
  const finishes: (() => void)[] = []
  mocks.online = true
  fetchMock.mockImplementation((_url: unknown, init?: RequestInit) => {
    const { habitIds } = JSON.parse(typeof init?.body === 'string' ? init.body : '') as { habitIds: string[] }
    return new Promise(resolve => { finishes.push(() => resolve(Response.json({ results: habitIds.map((habitId, index) => ({ index, status: 'Success', habitId, error: null })) }))) })
  })
  const mutation = useBulkDeleteHabits() as unknown as MutationConfig<{ results: { habitId: string }[] }, string[], unknown>
  const ids = Array.from({ length: 101 }, (_, index) => `habit-${index}`)
  const pending = mutation.mutationFn(ids)
  try {
    await vi.waitFor(() => expect(finishes).toHaveLength(1))
    advanceAccountGeneration()
    setAccountId('account-b')
    for (const finish of finishes) finish()
    const outcome = await pending
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(outcome.results.map(result => result.habitId)).toEqual(ids.slice(0, 100))
  } finally {
    for (const finish of finishes) finish()
    await pending
    client.clear()
    mocks.useQueryClient.mockReturnValue(mocks.queryClient)
    setAccountId(null)
  }
})
