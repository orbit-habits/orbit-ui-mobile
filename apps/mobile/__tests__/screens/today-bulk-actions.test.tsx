import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import type { MutationFunctionContext } from '@tanstack/react-query'
import TodayScreen from '@/app/(tabs)/index'
vi.mock('@/hooks/use-push-notifications', () => ({ usePushNotifications: () => ({ requestFirstUsePermission: vi.fn(async () => {}) }) }))

vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')

type RenderedTree = { unmount: () => void }
type ComponentProps = Record<string, unknown>

function findBulkActionProps(node: React.ReactNode): ComponentProps | null {
  if (!React.isValidElement<ComponentProps & { children?: React.ReactNode }>(node)) return null
  if (
    typeof node.props.onLog === 'function'
    && typeof node.props.onSkip === 'function'
    && typeof node.props.onDelete === 'function'
  ) {
    return node.props
  }

  for (const child of React.Children.toArray(node.props.children)) {
    const props = findBulkActionProps(child)
    if (props) return props
  }
  return null
}

const mocks = vi.hoisted(() => ({
  bulkBarProps: null as ComponentProps | null,
  modalProps: null as ComponentProps | null,
  execute: vi.fn(),
  habitsById: new Map<string, NormalizedHabit>(),
  queryClient: null as import('@tanstack/react-query').QueryClient | null,
  invalidateQueries: vi.fn(async () => {}),
  OfflineMutationPreflightError: class OfflineMutationPreflightError extends Error {},
  clearSelection: vi.fn(),
  settleBulkHabitResolutions: vi.fn(),
  showToast: vi.fn(),
  store: {
    activeFilters: {},
    activeView: 'today',
    showCompleted: false,
    isSelectMode: true,
    selectedHabitIds: new Set(['habit-1']),
    showCreateModal: false,
    setShowCreateModal: vi.fn(),
    toggleSelectMode: vi.fn(),
    selectAllHabits: vi.fn(),
    clearSelection: vi.fn(),
    checkAllDoneCelebration: vi.fn(),
    bulkMotionGeneration: 0,
    bulkMotionActive: false,
    beginBulkMotion: vi.fn(),
    endBulkMotion: vi.fn(),
  },
}))

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  const queryClient = new actual.QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  mocks.queryClient = queryClient
  vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(mocks.invalidateQueries)

  return {
    ...actual,
    useQuery: vi.fn(),
    useQueryClient: () => queryClient,
    useMutation: (config: {
      mutationFn: (variables: unknown, functionContext: MutationFunctionContext) => Promise<unknown>
      onMutate?: (variables: unknown, functionContext: MutationFunctionContext) => unknown
      onSuccess?: (result: unknown, variables: unknown, context: unknown, functionContext: MutationFunctionContext) => unknown
      onError?: (error: Error, variables: unknown, context: unknown, functionContext: MutationFunctionContext) => unknown
      onSettled?: (
        result: unknown,
        error: Error | null,
        variables: unknown,
        context: unknown,
        functionContext: MutationFunctionContext,
      ) => unknown
    }) => ({
      mutateAsync: async (variables: unknown) => {
        const functionContext: MutationFunctionContext = { client: queryClient, meta: undefined, mutationKey: undefined }
        const context = await config.onMutate?.(variables, functionContext)
        try {
          const result = await config.mutationFn(variables, functionContext)
          await config.onSuccess?.(result, variables, context, functionContext)
          await config.onSettled?.(result, null, variables, context, functionContext)
          return result
        } catch (error: unknown) {
          const mutationError = error instanceof Error ? error : new Error(String(error))
          await config.onError?.(mutationError, variables, context, functionContext)
          await config.onSettled?.(undefined, mutationError, variables, context, functionContext)
          throw mutationError
        }
      },
    }),
  }
})

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(() => Promise.resolve(null)),
    setItem: vi.fn(() => Promise.resolve()),
    removeItem: vi.fn(() => Promise.resolve()),
  },
}))

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}))

vi.mock('expo-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useFocusEffect: (callback: () => void | (() => void)) => {
    React.useEffect(callback, [callback])
  },
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))


vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { timeZone: 'UTC' } }),
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: vi.fn(),
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: vi.fn(),
}))

vi.mock('@/lib/offline-mutations', () => ({
  createTempEntityId: vi.fn(),
  isQueuedResult: (value: unknown) => (
    typeof value === 'object' && value !== null && 'queued' in value
  ),
  OfflineMutationPreflightError: mocks.OfflineMutationPreflightError,
}))

vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: (options: unknown) => mocks.execute(options),
}))

vi.mock('@/lib/orbit-widget', () => ({
  syncWidgetData: vi.fn(async () => {}),
}))


vi.mock('@/hooks/use-habit-queries', async (importOriginal) => {
const actual = await importOriginal<typeof import('@/hooks/use-habit-queries')>()
return { ...actual,
  useHabitCountLoaded: () => ({ count: mocks.habitsById.size, isLoaded: true }),
  useHabits: () => ({ data: { habitsById: mocks.habitsById, childrenByParent: new Map() } }) }
})

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showToast: mocks.showToast, showQueued: vi.fn() }),
}))

vi.mock('@/stores/ui-store', () => ({
  useUIStore: Object.assign(
    (selector: (state: typeof mocks.store) => unknown) => selector(mocks.store),
    { getState: () => mocks.store, subscribe: () => () => {} },
  ),
}))

vi.mock('@/components/habit-list', () => ({
  HabitList: React.forwardRef(function MockHabitList(
    _props: ComponentProps,
    ref: React.ForwardedRef<unknown>,
  ) {
    React.useImperativeHandle(ref, () => ({
      settleBulkHabitResolutions: mocks.settleBulkHabitResolutions,
      markRecentlyCompleted: vi.fn(),
      checkAndPromptParentLog: vi.fn(),
    }))
    return null
  }),
}))

vi.mock('@/components/habits/selection-tray', () => ({
  SelectionTray: (props: ComponentProps) => {
    mocks.bulkBarProps = props
    return null
  },
}))

vi.mock('@/components/shell/shell-composer-slot', () => ({
  useShellComposerSlot: (enabled: boolean, content: React.ReactElement<ComponentProps>) => {
    if (!enabled) return
    mocks.bulkBarProps = findBulkActionProps(content)
  },
}))

vi.mock('@/components/today/today-date-control', () => ({
  TodayDateControl: () => null,
}))

vi.mock('@/components/today/today-astra', () => ({
  TodayAstra: () => null,
}))

vi.mock('@/components/today/today-modals', () => ({
  TodayModals: (props: ComponentProps) => {
    mocks.modalProps = props
    return null
  },
}))

vi.mock('@/lib/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/theme')>()
  return {
    ...actual,
    createTokensV2: () => ({ bg: '#000000' }),
  }
})

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }),
}))

vi.mock('@/app/(tabs)/use-today-date', () => ({
  useTodayDate: () => ({
    today: '2026-04-08',
    selectedDate: new Date('2026-04-08T00:00:00'),
    dateStr: '2026-04-08',
    dayName: 'Wednesday',
    numericDate: '08/04/2026', rowDate: { weekday: '', date: '08/04/2026' },
    nextDisabled: false,
    goToPreviousDay: vi.fn(),
    goToToday: vi.fn(),
    goToNextDay: vi.fn(),
  }),
}))

const mountedTrees: RenderedTree[] = []

function successfulExecution(options: unknown) {
  const mutation = options as {
    type: string
    payload: { habitIds?: string[]; items?: { habitId: string }[] } | null
  }
  const habitIds = mutation.payload?.habitIds
    ?? mutation.payload?.items?.map((item) => item.habitId)
    ?? []
  return Promise.resolve({
    results: habitIds.map((habitId, index) => ({
      index,
      habitId,
      status: 'Success' as const,
      logId: mutation.type === 'bulkLogHabits' ? `log-${index}` : undefined,
      error: null,
    })),
  })
}

async function renderToday(): Promise<void> {
  await TestRenderer.act(async () => {
    mountedTrees.push(TestRenderer.create(<TodayScreen />))
    await Promise.resolve()
  })
}

async function press(handler: unknown): Promise<void> {
  if (typeof handler !== 'function') throw new Error('Expected a production action handler')
  await TestRenderer.act(async () => {
    handler()
    await Promise.resolve()
    await Promise.resolve()
  })
}

afterEach(() => {
  vi.useRealTimers()
  while (mountedTrees.length > 0) {
    void TestRenderer.act(() => mountedTrees.pop()?.unmount())
  }
  mocks.queryClient?.clear()
})

describe('Hoje production bulk action path', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-04-08T12:00:00Z'))
    mocks.bulkBarProps = null
    mocks.modalProps = null
    mocks.showToast.mockReset()
    mocks.settleBulkHabitResolutions.mockReset()
    mocks.invalidateQueries.mockReset().mockResolvedValue(undefined)
    mocks.execute.mockReset().mockImplementation(successfulExecution)
    mocks.store.clearSelection = mocks.clearSelection
    mocks.clearSelection.mockReset()
    mocks.store.selectAllHabits.mockReset()
    mocks.store.selectedHabitIds = new Set(['habit-1'])
    const habit = createMockHabit({ id: 'habit-1', dueDate: '2026-04-08', scheduledDates: ['2026-04-08'] })
    mocks.habitsById = new Map([[habit.id, habit]])
  })

  it('clears a permanent skip rejection through the Today selection owner without Retry', async () => {
    await renderToday()
    mocks.execute.mockResolvedValueOnce({ results: [
      { index: 0, status: 'Failed', habitId: 'habit-1', error: 'Already completed', errorCode: 'HABIT_ALREADY_COMPLETED' },
    ] })
    await press(mocks.bulkBarProps?.onSkip)
    expect(mocks.modalProps?.showBulkSkipSheet).toBe(true)
    await press(() => (mocks.modalProps?.onConfirmBulkSkip as ((toDate?: string) => void) | undefined)?.())
    expect(mocks.clearSelection).toHaveBeenCalledOnce()
    expect(mocks.settleBulkHabitResolutions).not.toHaveBeenCalled()
    expect(mocks.showToast).toHaveBeenCalledExactlyOnceWith({ kind: 'neutral', message: 'errors.api.habitAlreadyDone' })
  })

  it('retains a transient skip rejection through the Today selection owner with Retry', async () => {
    await renderToday()
    mocks.store.selectAllHabits.mockClear()
    mocks.execute.mockResolvedValueOnce({ results: [
      { index: 0, status: 'Failed', habitId: 'habit-1', error: 'Mutation failed', errorCode: 'MUTATION_FAILED' },
    ] })
    await press(mocks.bulkBarProps?.onSkip)
    expect(mocks.modalProps?.showBulkSkipSheet).toBe(true)
    await press(() => (mocks.modalProps?.onConfirmBulkSkip as ((toDate?: string) => void) | undefined)?.())
    expect(mocks.clearSelection).not.toHaveBeenCalled()
    expect(mocks.store.selectAllHabits).toHaveBeenCalledWith(['habit-1'])
    const toast = mocks.showToast.mock.calls[0]?.[0]
    expect(toast?.actionLabel).toBe('habits.bulkBar.retryFailed')
    expect(toast?.onAction).toBeTypeOf('function')
    await press(toast?.onAction)
    expect(mocks.clearSelection).toHaveBeenCalledOnce()
  })

  it.each(['log', 'skip'] as const)('retains a rejected %s selection and replays Retry without an unhandled rejection', async (mode) => {
    const unhandledRejection = vi.fn()
    process.on('unhandledRejection', unhandledRejection)
    await renderToday()

    try {
      mocks.execute.mockRejectedValueOnce(new TypeError('Network request failed'))
      if (mode === 'log') {
        await press(mocks.bulkBarProps?.onLog)
      } else {
        await press(mocks.bulkBarProps?.onSkip)
        await press(() => (mocks.modalProps?.onConfirmBulkSkip as ((toDate?: string) => void) | undefined)?.())
      }
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mocks.showToast).toHaveBeenCalledExactlyOnceWith({
        kind: 'neutral',
        message: 'habits.bulkBar.connectionRetry',
        actionLabel: 'habits.bulkBar.retryFailed',
        onAction: expect.any(Function),
      })
      expect(mocks.clearSelection).not.toHaveBeenCalled()
      expect(mocks.store.selectAllHabits).toHaveBeenCalledExactlyOnceWith(['habit-1'])
      expect(mocks.settleBulkHabitResolutions).not.toHaveBeenCalled()
      expect(mocks.invalidateQueries).toHaveBeenCalled()
      const firstRequest = mocks.execute.mock.calls[0]?.[0] as {
        type: string; payload: unknown; idempotencyKey: string
      }
      expect(firstRequest.type).toBe(mode === 'log' ? 'bulkLogHabits' : 'bulkSkipHabits')
      expect(firstRequest.idempotencyKey).toBeTypeOf('string')
      await press(mocks.showToast.mock.calls[0]?.[0]?.onAction)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(mocks.execute).toHaveBeenNthCalledWith(2, expect.objectContaining({
        type: firstRequest.type,
        payload: firstRequest.payload,
        idempotencyKey: firstRequest.idempotencyKey,
      }))
      expect(mocks.execute).toHaveBeenCalledTimes(2)
      expect(mocks.clearSelection).toHaveBeenCalledOnce()
      expect(mocks.settleBulkHabitResolutions).toHaveBeenCalledExactlyOnceWith([
        { habitId: 'habit-1', mode },
      ], '2026-04-08')
    } finally {
      process.removeListener('unhandledRejection', unhandledRejection)
    }

    expect(unhandledRejection).not.toHaveBeenCalled()
    expect(mocks.showToast).toHaveBeenCalledOnce()
  })

  it('consumes a rejected delete execution and closes after refreshing', async () => {
    const unhandledRejection = vi.fn()
    process.on('unhandledRejection', unhandledRejection)
    await renderToday()

    await press(mocks.bulkBarProps?.onDelete)
    try {
      mocks.execute.mockRejectedValueOnce(new TypeError('Network request failed'))
      await press(mocks.modalProps?.onConfirmBulkDelete)
      await new Promise((resolve) => setTimeout(resolve, 0))
    } finally {
      process.removeListener('unhandledRejection', unhandledRejection)
    }

    expect(unhandledRejection).not.toHaveBeenCalled()
    expect(mocks.showToast).toHaveBeenCalledWith({
      kind: 'neutral',
      message: 'habits.bulkBar.connectionRefreshed',
    })
    expect(mocks.showToast.mock.calls[0]?.[0]?.onAction).toBeUndefined()
    expect(mocks.modalProps?.showBulkDeleteConfirm).toBe(false)
    expect(mocks.clearSelection).toHaveBeenCalledTimes(1)
    expect(mocks.invalidateQueries).toHaveBeenCalled()
  })

  it('reports offline log and skip refusals without clearing selection', async () => {
    await renderToday()

    mocks.execute.mockRejectedValueOnce(new mocks.OfflineMutationPreflightError())
    await press(mocks.bulkBarProps?.onLog)
    mocks.execute.mockRejectedValueOnce(new mocks.OfflineMutationPreflightError())
    await press(mocks.bulkBarProps?.onSkip)
    await press(() => (mocks.modalProps?.onConfirmBulkSkip as ((toDate?: string) => void) | undefined)?.())

    expect(mocks.showToast).toHaveBeenCalledTimes(2)
    expect(mocks.showToast).toHaveBeenNthCalledWith(1, {
      kind: 'neutral',
      message: 'habits.bulkBar.offlineFailure',
    })
    expect(mocks.showToast).toHaveBeenNthCalledWith(2, {
      kind: 'neutral',
      message: 'habits.bulkBar.offlineFailure',
    })
    expect(mocks.clearSelection).not.toHaveBeenCalled()
    expect(mocks.settleBulkHabitResolutions).not.toHaveBeenCalled()
  })

  it('keeps the delete confirmation and selection after an offline refusal, then retries online', async () => {
    await renderToday()

    await press(mocks.bulkBarProps?.onDelete)
    expect(mocks.modalProps?.showBulkDeleteConfirm).toBe(true)

    mocks.execute.mockRejectedValueOnce(new mocks.OfflineMutationPreflightError())
    await press(mocks.modalProps?.onConfirmBulkDelete)
    expect(mocks.showToast).toHaveBeenCalledWith({
      kind: 'neutral',
      message: 'habits.bulkBar.offlineFailure',
    })
    expect(mocks.modalProps?.showBulkDeleteConfirm).toBe(true)
    expect(mocks.modalProps?.selectedCount).toBe(1)
    expect(mocks.clearSelection).not.toHaveBeenCalled()

    await press(mocks.modalProps?.onConfirmBulkDelete)
    expect(mocks.modalProps?.showBulkDeleteConfirm).toBe(false)
    expect(mocks.clearSelection).toHaveBeenCalledTimes(1)
  })

  it('keeps every online path successful and clears selection after each action', async () => {
    await renderToday()

    expect(mocks.bulkBarProps?.skippableCount).toBe(1)
    await press(mocks.bulkBarProps?.onLog)
    await press(mocks.bulkBarProps?.onSkip)
    expect(mocks.modalProps?.showBulkSkipSheet).toBe(true)
    await press(() => (mocks.modalProps?.onConfirmBulkSkip as ((toDate?: string) => void) | undefined)?.())
    await press(mocks.bulkBarProps?.onDelete)
    await press(mocks.modalProps?.onConfirmBulkDelete)

    expect(mocks.execute).toHaveBeenCalledWith(expect.objectContaining({
      type: 'bulkSkipHabits',
      payload: { items: [{ habitId: 'habit-1', date: '2026-04-08', skipId: '11111111-1111-4111-8111-111111111111' }] },
    }))
    expect(mocks.settleBulkHabitResolutions).toHaveBeenNthCalledWith(1, [
      { habitId: 'habit-1', mode: 'log' },
    ], '2026-04-08')
    expect(mocks.settleBulkHabitResolutions).toHaveBeenNthCalledWith(2, [
      { habitId: 'habit-1', mode: 'skip' },
    ], '2026-04-08')
    expect(mocks.clearSelection).toHaveBeenCalledTimes(3)
    expect(mocks.modalProps?.showBulkDeleteConfirm).toBe(false)
    expect(mocks.showToast).not.toHaveBeenCalled()
    expect(mocks.queryClient?.getQueryData(habitKeys.deleted('habit-1'))).toEqual(['habit-1'])
  })

  it('forwards the chosen day from the skip sheet to bulkSkipHabits', async () => {
    await renderToday()

    await press(mocks.bulkBarProps?.onSkip)
    expect(mocks.modalProps?.showBulkSkipSheet).toBe(true)
    await press(() => (mocks.modalProps?.onConfirmBulkSkip as ((toDate?: string) => void) | undefined)?.('2026-04-13'))

    expect(mocks.execute).toHaveBeenCalledWith(expect.objectContaining({
      type: 'bulkSkipHabits',
      payload: {
        items: [{
          habitId: 'habit-1',
          date: '2026-04-08',
          toDate: '2026-04-13',
          skipId: '11111111-1111-4111-8111-111111111111',
        }],
      },
    }))
    expect(mocks.clearSelection).toHaveBeenCalledOnce()
  })
})
