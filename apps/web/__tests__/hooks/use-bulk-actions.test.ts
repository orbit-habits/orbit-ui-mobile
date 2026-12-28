import { createMockHabit, createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { renderHook, act, fireEvent, screen, waitFor } from '@testing-library/react'
import { createElement, useLayoutEffect, type ReactNode } from 'react'
import { useBulkActions } from '@/hooks/use-bulk-actions'
import type { HabitScheduleItem, NormalizedHabit } from '@orbit/shared/types/habit'
import type { HabitListHandle } from '@/components/habits/habit-list'
import { holdAccount, recoverSameAccount, replaceAccountWith } from '@/__tests__/support/account-change'
import { useUIStore } from '@/stores/ui-store'
import { API } from '@orbit/shared/api'
import { goalKeys, habitKeys, profileKeys } from '@orbit/shared/query'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toast } from '@/components/ui/toast'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { throughBffRoute } from '@/__tests__/support/bff-route-fetch'
import { useAppToastStore } from '@/stores/app-toast-store'

const VIEWED_DATE = '2026-04-01'
const LIST_KEY = habitKeys.list({ dateFrom: VIEWED_DATE, dateTo: VIEWED_DATE })
const [MOVE_A, MOVE_B, MOVE_C, MOVE_PARENT] = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`) as [string, string, string, string]
const mockFetch = vi.fn()
const cookieAccount = vi.hoisted(() => ({ current: 'user-1' }))
const queuedReplies: Array<() => Response | Promise<Response>> = []

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken(cookieAccount.current) } : undefined), set: vi.fn() }),
}))

const translationLocale = vi.hoisted(() => ({ current: 'en' }))

vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  return { ...actual, useTranslations: () => actual.createTranslator({
    locale: translationLocale.current, messages: translationLocale.current === 'en' ? en : ptBR,
  }) }
})

function ToastHost() {
  const current = useAppToastStore((state) => state.currentToast)
  if (!current) return null
  const { id, toast } = current
  const hosted = (toast.kind === 'neutral' || toast.kind === 'lost') && toast.actionLabel ? { ...toast, onAction: () => useAppToastStore.getState().triggerAction(id) } : toast
  return createElement(Toast, { key: id, ...hosted, onDismiss: () => useAppToastStore.getState().dismissToast(id) })
}
const createWrapper = (client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) =>
  function Wrapper({ children }: { children?: ReactNode }) { return createElement(QueryClientProvider, { client }, children, createElement(ToastHost)) }
const apiCalls = (method: string, path: string) => mockFetch.mock.calls.filter(([url, init]) =>
  ((init as RequestInit | undefined)?.method ?? 'GET') === method && new URL(String(url), 'http://localhost').pathname === path)
const sentBodies = (method: string, path: string) => apiCalls(method, path).map(([, init]) => JSON.parse((init as { body: string }).body) as Record<string, unknown>)
const sentItems = (path: string) => sentBodies('POST', path).map((body) => body.items)
const renderedToast = () => document.querySelector('[data-toast-message]')?.textContent ?? null
const retryButtonLabel = () => (translationLocale.current === 'en' ? 'Retry failed only' : 'Tentar de novo')
function holdNextReply() {
  let resolve!: (response: Response) => void
  const reply = new Promise<Response>((res) => { resolve = res })
  queuedReplies.push(() => reply)
  return (body: unknown) => resolve(Response.json(body))
}

function renderBulkActions(
  selectedHabitIds: Set<string>,
  completionReadOnly = false,
  habitsById = new Map(Array.from(selectedHabitIds, id => [id, createMockHabit({ id })])),
  onReadOnlyCommit?: () => void,
  accountTimeZone?: string,
) {
  let currentHabitsById = habitsById
  let currentCompletionReadOnly = completionReadOnly
  const onSuccess = vi.fn()
  const onPartialFailure = vi.fn()
  const settleBulkHabitResolutions = vi.fn()
  const habitListRef = {
    current: { settleBulkHabitResolutions },
  } as unknown as React.RefObject<HabitListHandle | null>
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  client.setQueryData(LIST_KEY, Array.from(habitsById.values(), (h) => createMockHabitScheduleItem({
    id: h.id, ...(h.isGeneral ? { isGeneral: true, frequencyUnit: null } : {}),
    dueDate: VIEWED_DATE, scheduledDates: [VIEWED_DATE], instances: [{ date: VIEWED_DATE, status: 'Pending', logId: null }],
  })))
  client.setQueryData(goalKeys.list({}), [])
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: accountTimeZone ?? 'UTC' }))

  const { result, rerender } = renderHook(() => {
    const actions = useBulkActions({
      selectedHabitIds,
      selectedDateStr: VIEWED_DATE,
      completionReadOnly: currentCompletionReadOnly,
      accountTimeZone,
      habitsById: currentHabitsById,
      habitListRef,
      onSuccess,
      onPartialFailure,
    })
    useLayoutEffect(() => {
      if (currentCompletionReadOnly) onReadOnlyCommit?.()
    })
    return actions
  }, { wrapper: createWrapper(client) })

  return {
    client, result, onSuccess, onPartialFailure, settleBulkHabitResolutions,
    setHabitsById(value: Map<string, NormalizedHabit>) {
      currentHabitsById = value
      rerender()
    },
    setCompletionReadOnly(value: boolean) {
      currentCompletionReadOnly = value
      rerender()
    },
  }
}

function bulkSuccess(ids: string[], log = false) {
  return { results: ids.map((habitId, index) => ({ index, habitId, status: 'Success' as const, ...(log ? { logId: `log-${habitId}` } : {}), error: null })) }
}

function resetBulkTest() {
  queuedReplies.length = 0
  cookieAccount.current = 'user-1'
  mockFetch.mockReset().mockImplementation((url: unknown, init?: RequestInit) => {
    if (queuedReplies.length > 0) return Promise.resolve(queuedReplies.shift()!())
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { items?: { habitId: string }[]; habitIds?: string[] } : {}
    const ids = body.items?.map((item) => item.habitId) ?? body.habitIds ?? []
    return Promise.resolve(Response.json(bulkSuccess(ids, new URL(String(url), 'http://localhost').pathname === API.habits.bulkLog)))
  })
  vi.stubGlobal('fetch', vi.fn(throughBffRoute(mockFetch)))
  holdAccount('user-1')
  useAppToastStore.getState().dismissAllToasts()
  useUIStore.setState(useUIStore.getInitialState())
}
beforeEach(resetBulkTest)

describe('useBulkActions reversibility boundary', () => {
  it.each([false, true])('excludes General habits from bulk Skip, mixed=%s', async (mixed) => {
    const general = createMockHabit({ id: 'general', isGeneral: true, frequencyUnit: null })
    const daily = createMockHabit({ id: 'daily' })
    const habits = mixed ? [general, daily] : [general]
    const { result } = renderBulkActions(new Set(habits.map(habit => habit.id)), false,
      new Map(habits.map(habit => [habit.id, habit])))
    await act(async () => { await result.current.confirmBulkSkip() })
    expect(sentItems(API.habits.bulkSkip)).toEqual(mixed ? [[{ habitId: 'daily', date: VIEWED_DATE, skipId: expect.any(String) }]] : [])
    expect(result.current.skippableCount).toBe(mixed ? 1 : 0)
  })

  it.each([false, true])('excludes a selected General habit missing after search from bulk Skip, mixed=%s', async (mixed) => {
    const general = createMockHabit({ id: 'general', isGeneral: true, frequencyUnit: null })
    const daily = createMockHabit({ id: 'daily' })
    const habits = mixed ? [general, daily] : [general]
    const { result, setHabitsById } = renderBulkActions(new Set(habits.map(habit => habit.id)), false,
      new Map(habits.map(habit => [habit.id, habit])))

    act(() => { setHabitsById(new Map(mixed ? [[daily.id, daily]] : [])) })

    expect(result.current.skippableCount).toBe(mixed ? 1 : 0)
    await act(async () => { await result.current.confirmBulkSkip() })
    expect(sentItems(API.habits.bulkSkip)).toEqual(mixed ? [[{ habitId: 'daily', date: VIEWED_DATE, skipId: expect.any(String) }]] : [])
  })

  afterEach(() => {
    translationLocale.current = 'en'
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it.each([
    { locale: 'en', reason: 'This habit is not due yet on that date.', message: '2 selected rows could not be updated.' },
    { locale: 'pt-BR', reason: 'Este hábito ainda não está disponível nessa data.', message: 'Não foi possível atualizar 2 linhas selecionadas.' },
  ])('retries only transient rows from a mixed skip and explains the permanent reason in $locale', async ({ locale, reason, message }) => {
    translationLocale.current = locale
    queuedReplies.push(() => Response.json({ results: [
      { index: 0, status: 'Failed', habitId: 'permanent', error: 'Not due', errorCode: 'HABIT_NOT_YET_DUE' },
      { index: 1, status: 'Failed', habitId: 'retry-a', error: 'Conflict', errorCode: 'CONCURRENT_UPDATE_CONFLICT' },
      { index: 2, status: 'Failed', habitId: 'retry-b', error: 'Server failed', errorCode: 'MUTATION_FAILED' },
      { index: 3, status: 'Success', habitId: 'done', error: null, errorCode: null },
    ] }))
    const { result, onPartialFailure, onSuccess, settleBulkHabitResolutions } = renderBulkActions(new Set(['permanent', 'retry-a', 'retry-b', 'done']))
    await act(async () => { await result.current.confirmBulkSkip() })
    expect(onPartialFailure).toHaveBeenCalledWith(['retry-a', 'retry-b'])
    expect(settleBulkHabitResolutions).toHaveBeenCalledWith([{ habitId: 'done', mode: 'skip' }], VIEWED_DATE)
    expect(renderedToast()).toBe(`${reason}\n${message}`)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: retryButtonLabel() })) })
    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce())
    expect(sentItems(API.habits.bulkSkip).at(-1)).toEqual([
      { habitId: 'retry-a', date: VIEWED_DATE, skipId: expect.any(String) },
      { habitId: 'retry-b', date: VIEWED_DATE, skipId: expect.any(String) },
    ])
  })

  it.each([
    { locale: 'en', reason: 'This habit is already done for that date.' },
    { locale: 'pt-BR', reason: 'Este hábito já foi feito nessa data.' },
  ])('clears a permanently rejected skip and explains it without Retry in $locale', async ({ locale, reason }) => {
    translationLocale.current = locale
    queuedReplies.push(() => Response.json({ results: [
      { index: 0, status: 'Failed', habitId: 'h-1', error: 'Already completed', errorCode: 'HABIT_ALREADY_COMPLETED' },
    ] }))
    const { result, onSuccess, onPartialFailure } = renderBulkActions(new Set(['h-1']))
    await act(async () => { await result.current.confirmBulkSkip() })
    expect(onSuccess).toHaveBeenCalledOnce()
    expect(onPartialFailure).not.toHaveBeenCalled()
    expect(renderedToast()).toBe(reason)
    expect(screen.queryByRole('button', { name: retryButtonLabel() })).toBeNull()
    translationLocale.current = 'en'
  })

  it.each([
    { locale: 'en', message: '1 selected row could not be updated.' },
    { locale: 'pt-BR', message: 'Não foi possível atualizar 1 linha selecionada.' },
  ])('keeps only transient skip failures selected with a singular Retry message in $locale', async ({ locale, message }) => {
    translationLocale.current = locale
    queuedReplies.push(() => Response.json({ results: [
      { index: 0, status: 'Success', habitId: 'h-1', error: null, errorCode: null },
      { index: 1, status: 'Failed', habitId: 'h-2', error: 'Mutation failed', errorCode: 'MUTATION_FAILED' },
    ] }))
    const { result, onSuccess, onPartialFailure } = renderBulkActions(new Set(['h-1', 'h-2']))
    await act(async () => { await result.current.confirmBulkSkip() })
    expect(onPartialFailure).toHaveBeenCalledWith(['h-2'])
    expect(onSuccess).not.toHaveBeenCalled()
    expect(renderedToast()).toBe(message)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: retryButtonLabel() })) })
    await waitFor(() => expect(sentItems(API.habits.bulkSkip)).toHaveLength(2))
    expect(sentItems(API.habits.bulkSkip).at(-1)).toEqual([{ habitId: 'h-2', date: VIEWED_DATE, skipId: expect.any(String) }])
    translationLocale.current = 'en'
  })

  it.each([
    ['log', API.habits.bulkLog, 'confirmBulkLog'],
    ['skip', API.habits.bulkSkip, 'confirmBulkSkip'],
  ] as const)('blocks bulk %s after account midnight without a rerender', async (_name, path, action) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-09T09:59:00Z'))
    const { result } = renderBulkActions(new Set(['h-1']), false, undefined, undefined, 'Pacific/Honolulu')
    vi.setSystemTime(new Date('2026-04-09T10:01:00Z'))
    await act(async () => { await result.current[action]() })
    expect(apiCalls('POST', path)).toHaveLength(0)
  })

  it('disarms the delete confirmation when another account replaces the tab', async () => {
    const { result } = renderBulkActions(new Set(['h-1', 'h-2']))
    act(() => result.current.setShowBulkDeleteConfirm(true))
    expect(result.current.showBulkDeleteConfirm).toBe(true)

    await replaceAccountWith('user-2')

    expect(result.current.showBulkDeleteConfirm).toBe(false)
    expect(apiCalls('DELETE', API.habits.bulk)).toHaveLength(0)
  })

  it('does not apply an old bulk result after another account replaces the tab', async () => {
    const finishLog = holdNextReply()
    const { result, onSuccess, settleBulkHabitResolutions } = renderBulkActions(new Set(['h-1']))
    act(() => { void result.current.confirmBulkLog() })
    await waitFor(() => expect(apiCalls('POST', API.habits.bulkLog)).toHaveLength(1))

    await replaceAccountWith('user-2')
    await act(async () => { finishLog(bulkSuccess(['h-1'], true)) })

    expect(settleBulkHabitResolutions).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(renderedToast()).toBeNull()
  })

  it('keeps the delete confirmation when the same account recovers from a rejected refresh', async () => {
    const { result } = renderBulkActions(new Set(['h-1', 'h-2']))
    act(() => result.current.setShowBulkDeleteConfirm(true))

    await recoverSameAccount('user-1')

    expect(result.current.showBulkDeleteConfirm).toBe(true)
  })

  it('skips the selection on the viewed historical date with no confirmation state to clear', async () => {
    const { client, result, onSuccess, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['h-1', 'h-2']),
    )

    expect(result.current).not.toHaveProperty('showBulkSkipConfirm')
    expect(client.getQueryState(profileKeys.detail())?.isInvalidated).toBe(false)

    await act(async () => {
      await result.current.confirmBulkSkip()
    })

    expect(sentItems(API.habits.bulkSkip)).toEqual([[
      { habitId: 'h-1', date: VIEWED_DATE, skipId: expect.any(String) },
      { habitId: 'h-2', date: VIEWED_DATE, skipId: expect.any(String) },
    ]])
    expect(client.getQueryData<HabitScheduleItem[]>(LIST_KEY)?.map((item) => [item.id, item.scheduledDates])).toEqual([['h-1', []], ['h-2', []]])
    expect(client.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
    expect(settleBulkHabitResolutions).toHaveBeenCalledWith([
      { habitId: 'h-1', mode: 'skip' },
      { habitId: 'h-2', mode: 'skip' },
    ], VIEWED_DATE)
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it('logs the selection on the viewed historical date with no confirmation state to clear', async () => {
    const { client, result, onSuccess, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['h-1', 'h-2']),
    )

    expect(result.current).not.toHaveProperty('showBulkLogConfirm')
    expect(client.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(false)

    await act(async () => {
      await result.current.confirmBulkLog()
    })

    expect(sentItems(API.habits.bulkLog)).toEqual([[{ habitId: 'h-1', date: VIEWED_DATE }, { habitId: 'h-2', date: VIEWED_DATE }]])
    expect(client.getQueryData<HabitScheduleItem[]>(LIST_KEY)?.map((item) => [item.id, item.isCompleted])).toEqual([['h-1', true], ['h-2', true]])
    expect(client.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(true)
    expect(settleBulkHabitResolutions).toHaveBeenCalledWith([
      { habitId: 'h-1', mode: 'log' },
      { habitId: 'h-2', mode: 'log' },
    ], VIEWED_DATE)
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it.each(['log', 'skip', 'delete', 'move'] as const)('sends the held account to bulk %s and offers no retry on account switch', async (action) => {
    cookieAccount.current = 'user-2'
    const { result, onPartialFailure } = renderBulkActions(new Set([MOVE_A]))
    await act(async () => {
      if (action === 'log') await result.current.confirmBulkLog()
      else if (action === 'skip') await result.current.confirmBulkSkip()
      else if (action === 'delete') await result.current.confirmBulkDelete()
      else await expect(result.current.confirmBulkMove([MOVE_A], null)).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_CHANGED' })
    })
    expect(mockFetch).not.toHaveBeenCalled()
    expect(renderedToast()).toBe('Your account changed. Reload to continue.')
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry failed only' })).toBeNull()
    expect(onPartialFailure).not.toHaveBeenCalled()
  })

  it.each([
    ['log', API.habits.bulkLog, 'confirmBulkLog', 'log'],
    ['skip', API.habits.bulkSkip, 'confirmBulkSkip', 'skip'],
  ] as const)('keeps a delayed bulk %s result on its mutation date', async (
    _name,
    path,
    action,
    mode,
  ) => {
    const resolveRequest = holdNextReply()
    const settleBulkHabitResolutions = vi.fn()
    const habitListRef = {
      current: { settleBulkHabitResolutions },
    } as unknown as React.RefObject<HabitListHandle | null>
    let viewedDate = VIEWED_DATE
    const { result, rerender } = renderHook(() => useBulkActions({
      selectedHabitIds: new Set(['h-1']),
      selectedDateStr: viewedDate,
      completionReadOnly: false,
      habitsById: new Map([['h-1', createMockHabit({ id: 'h-1' })]]),
      habitListRef,
      onSuccess: vi.fn(),
      onPartialFailure: vi.fn(),
    }), { wrapper: createWrapper() })

    let request!: Promise<void>
    act(() => { request = result.current[action]() })
    viewedDate = '2026-04-02'
    rerender()
    await act(async () => {
      resolveRequest(bulkSuccess(['h-1'], mode === 'log'))
      await request
    })

    expect(sentItems(path)).toEqual([[
      mode === 'skip'
        ? { habitId: 'h-1', date: VIEWED_DATE, skipId: expect.any(String) }
        : { habitId: 'h-1', date: VIEWED_DATE },
    ]])
    expect(settleBulkHabitResolutions).toHaveBeenCalledWith(
      [{ habitId: 'h-1', mode }],
      VIEWED_DATE,
    )
  })

  it.each([
    ['log', 'confirmBulkLog'],
    ['skip', 'confirmBulkSkip'],
  ] as const)('preserves the new date selection when delayed bulk %s completes', async (
    _name,
    action,
  ) => {
    const resolveRequest = holdNextReply()
    let viewedDate = VIEWED_DATE
    let selection = new Set(['h-1'])
    const onSuccess = vi.fn(() => { selection = new Set() })
    const onPartialFailure = vi.fn((ids: string[]) => { selection = new Set(ids) })
    const settleBulkHabitResolutions = vi.fn()
    const habitListRef = {
      current: { settleBulkHabitResolutions },
    } as unknown as React.RefObject<HabitListHandle | null>
    const { result, rerender } = renderHook(() => useBulkActions({
      selectedHabitIds: selection,
      selectedDateStr: viewedDate,
      completionReadOnly: false,
      habitsById: new Map([['h-1', createMockHabit({ id: 'h-1' })]]),
      habitListRef,
      onSuccess,
      onPartialFailure,
    }), { wrapper: createWrapper() })

    let request!: Promise<void>
    act(() => { request = result.current[action]() })
    viewedDate = '2026-04-02'
    selection = new Set(['h-2'])
    rerender()
    await act(async () => {
      resolveRequest(bulkSuccess(['h-1'], _name === 'log'))
      await request
    })

    expect(settleBulkHabitResolutions).toHaveBeenCalledWith(
      [{ habitId: 'h-1', mode: _name }], VIEWED_DATE,
    )
    expect(selection).toEqual(new Set(['h-2']))
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onPartialFailure).not.toHaveBeenCalled()
    expect(renderedToast()).toBe(_name === 'skip' ? '1 habit skipped.' : null)
  })

  it.each([
    ['log', 'confirmBulkLog'],
    ['skip', 'confirmBulkSkip'],
  ] as const)('does not select old failed bulk %s rows on the new date', async (
    _name,
    action,
  ) => {
    const resolveRequest = holdNextReply()
    let viewedDate = VIEWED_DATE
    let selection = new Set(['h-1'])
    const onSuccess = vi.fn(() => { selection = new Set() })
    const onPartialFailure = vi.fn((ids: string[]) => { selection = new Set(ids) })
    const { result, rerender } = renderHook(() => useBulkActions({
      selectedHabitIds: selection,
      selectedDateStr: viewedDate,
      completionReadOnly: false,
      habitsById: new Map([['h-1', createMockHabit({ id: 'h-1' })]]),
      habitListRef: { current: { settleBulkHabitResolutions: vi.fn() } } as unknown as React.RefObject<HabitListHandle | null>,
      onSuccess,
      onPartialFailure,
    }), { wrapper: createWrapper() })

    let request!: Promise<void>
    act(() => { request = result.current[action]() })
    viewedDate = '2026-04-02'
    selection = new Set(['h-2'])
    rerender()
    await act(async () => {
      resolveRequest({ results: [{ index: 0, habitId: 'h-1', status: 'Failed', logId: null, error: 'Failed' }] })
      await request
    })

    expect(selection).toEqual(new Set(['h-2']))
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onPartialFailure).not.toHaveBeenCalled()
    expect(renderedToast()).toBeNull()
  })

  it('keeps the confirmation for the irreversible bulk delete', async () => {
    const { client, result } = renderBulkActions(new Set([MOVE_A]))

    expect(result.current.showBulkDeleteConfirm).toBe(false)

    act(() => {
      result.current.setShowBulkDeleteConfirm(true)
    })
    expect(result.current.showBulkDeleteConfirm).toBe(true)
    expect(apiCalls('DELETE', API.habits.bulk)).toHaveLength(0)

    await act(async () => {
      await result.current.confirmBulkDelete()
    })
    expect(sentBodies('DELETE', API.habits.bulk)).toEqual([{ habitIds: [MOVE_A] }])
    expect(client.getQueryData<HabitScheduleItem[]>(LIST_KEY)).toEqual([])
    expect(client.getQueryState(goalKeys.list({}))?.isInvalidated).toBe(true)
    expect(renderedToast()).toBe('1 habit deleted')
    expect(result.current.showBulkDeleteConfirm).toBe(false)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Undo' })) })
    await waitFor(() => expect(sentBodies('POST', API.habits.bulkRestore)).toEqual([{ habitIds: [MOVE_A] }]))
  })

  it('retries only failed rows and keeps them selected', async () => {
    queuedReplies.push(() => Response.json({ results: [
      { index: 0, habitId: 'h-1', status: 'Success', logId: 'log-h-1', error: null },
      { index: 1, habitId: 'h-2', status: 'Failed', logId: null, error: 'Failed' },
    ] }))
    const { client, result, onPartialFailure } = renderBulkActions(new Set(['h-1', 'h-2']))

    await act(async () => {
      await result.current.confirmBulkLog()
    })

    expect(onPartialFailure).toHaveBeenCalledWith(['h-2'])
    expect(client.getQueryData<HabitScheduleItem[]>(LIST_KEY)?.map((item) => [item.id, item.isCompleted])).toEqual([['h-1', true], ['h-2', false]])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry failed only' })) })
    await waitFor(() => expect(sentItems(API.habits.bulkLog)).toHaveLength(2))
    expect(sentItems(API.habits.bulkLog).at(-1)).toEqual([{ habitId: 'h-2', date: VIEWED_DATE }])
  })

  it.each(['log', 'skip'] as const)('refuses a queued %s retry after rollover', async (action) => {
    const path = action === 'log' ? API.habits.bulkLog : API.habits.bulkSkip
    queuedReplies.push(() => Response.json({ results: [{ index: 0, habitId: 'h-1', status: 'Failed', logId: null, error: 'Failed' }] }))
    const { result, setCompletionReadOnly } = renderBulkActions(new Set(['h-1']))
    await act(async () => {
      if (action === 'log') await result.current.confirmBulkLog()
      else await result.current.confirmBulkSkip()
    })
    const retryButton = screen.getByRole('button', { name: 'Retry failed only' })
    act(() => setCompletionReadOnly(true))
    await act(async () => {
      fireEvent.click(retryButton)
      await Promise.resolve()
    })
    expect(apiCalls('POST', path)).toHaveLength(1)
  })

  it.each(['log', 'skip'] as const)('refuses a queued %s retry before passive effects after rollover', async (action) => {
    const path = action === 'log' ? API.habits.bulkLog : API.habits.bulkSkip
    queuedReplies.push(() => Response.json({ results: [{ index: 0, habitId: 'h-1', status: 'Failed', logId: null, error: 'Failed' }] }))
    const { result, setCompletionReadOnly } = renderBulkActions(
      new Set(['h-1']), false, undefined, () => useAppToastStore.getState().triggerAction(),
    )
    await act(async () => {
      if (action === 'log') await result.current.confirmBulkLog()
      else await result.current.confirmBulkSkip()
    })
    expect(screen.getByRole('button', { name: 'Retry failed only' })).toBeInTheDocument()
    await act(async () => { setCompletionReadOnly(true) })
    expect(apiCalls('POST', path)).toHaveLength(1)
  })

  it('sends only selected habits when a child is excluded', async () => {
    const habitsById = new Map<string, NormalizedHabit>([
      ['parent', { id: 'parent', parentId: null } as NormalizedHabit],
      ['child-a', { id: 'child-a', parentId: 'parent' } as NormalizedHabit],
      ['child-b', { id: 'child-b', parentId: 'parent' } as NormalizedHabit],
    ])
    const { result } = renderBulkActions(new Set(['parent', 'child-b']), false, habitsById)

    await act(async () => {
      await result.current.confirmBulkDelete()
    })

    expect(sentBodies('DELETE', API.habits.bulk)).toEqual([{ habitIds: ['parent', 'child-b'] }])
  })

  it('does not send an empty delete request', async () => {
    const { result } = renderBulkActions(new Set())

    await act(async () => { await result.current.confirmBulkDelete() })

    expect(apiCalls('DELETE', API.habits.bulk)).toHaveLength(0)
  })

  it('sends only selected habits to log and skip', async () => {
    const { result } = renderBulkActions(new Set(['parent', 'child-b']))

    await act(async () => {
      await result.current.confirmBulkLog()
      await result.current.confirmBulkSkip()
    })

    const selected = [
      { habitId: 'parent', date: VIEWED_DATE },
      { habitId: 'child-b', date: VIEWED_DATE },
    ]
    expect(sentItems(API.habits.bulkLog)).toEqual([selected])
    expect(sentItems(API.habits.bulkSkip)).toEqual([[
      { habitId: 'parent', date: VIEWED_DATE, skipId: expect.any(String) },
      { habitId: 'child-b', date: VIEWED_DATE, skipId: expect.any(String) },
    ]])
  })

  it.each([
    {
      locale: 'en',
      moved: '2 habits moved to Monday, April 6.',
      undo: 'Undo',
      endedReason: 'This habit ends before the chosen day.',
      movedOne: '1 habit moved to Monday, April 6.',
    },
    {
      locale: 'pt-BR',
      moved: '2 hábitos foram para segunda-feira, 6 de abril.',
      undo: 'Desfazer',
      endedReason: 'Este hábito termina antes do dia escolhido.',
      movedOne: '1 hábito foi para segunda-feira, 6 de abril.',
    },
  ])('moves selected habits to a chosen day, keeps MOVE_AFTER_END_DATE selected with its reason, and undoes in $locale', async ({
    locale,
    moved,
    undo,
    endedReason,
    movedOne,
  }) => {
    translationLocale.current = locale
    const { client, result, onSuccess, onPartialFailure } = renderBulkActions(new Set(['h-1', 'h-2']))

    await act(async () => {
      await result.current.confirmBulkSkip('2026-04-06')
    })

    const sent = sentItems(API.habits.bulkSkip).at(-1) as { habitId: string; date: string; toDate: string; skipId: string }[]
    expect(sent).toEqual([
      { habitId: 'h-1', date: VIEWED_DATE, toDate: '2026-04-06', skipId: expect.any(String) },
      { habitId: 'h-2', date: VIEWED_DATE, toDate: '2026-04-06', skipId: expect.any(String) },
    ])
    expect(onSuccess).toHaveBeenCalledOnce()
    expect(renderedToast()).toBe(moved)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: undo }))
    })
    await waitFor(() => expect(sentItems(API.habits.bulkUndoSkip)).toEqual([[
      { habitId: 'h-1', skipId: sent[0]!.skipId },
      { habitId: 'h-2', skipId: sent[1]!.skipId },
    ]]))
    expect(client.getQueryData<HabitScheduleItem[]>(LIST_KEY)?.map((item) => [item.id, item.scheduledDates])).toEqual([
      ['h-1', [VIEWED_DATE]],
      ['h-2', [VIEWED_DATE]],
    ])

    queuedReplies.push(() => Response.json({
      results: [
        { index: 0, status: 'Success', habitId: 'h-1', error: null, errorCode: null },
        { index: 1, status: 'Failed', habitId: 'h-2', error: 'Ends before day', errorCode: 'MOVE_AFTER_END_DATE' },
      ],
    }))
    await act(async () => {
      await result.current.confirmBulkSkip('2026-04-06')
    })
    expect(onPartialFailure).toHaveBeenCalledWith(['h-2'])
    expect(renderedToast()).toBe(`${movedOne}\n${endedReason}`)
    expect(screen.getByRole('button', { name: undo })).toBeInTheDocument()
  })

  it('refuses completion but allows deletion on an old date', async () => {
    const { result, onSuccess, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['h-1']),
      true,
    )

    await act(async () => {
      await result.current.confirmBulkLog()
      await result.current.confirmBulkSkip()
      await result.current.confirmBulkDelete()
    })

    expect(apiCalls('POST', API.habits.bulkLog)).toHaveLength(0)
    expect(apiCalls('POST', API.habits.bulkSkip)).toHaveLength(0)
    expect(sentBodies('DELETE', API.habits.bulk)).toEqual([{ habitIds: ['h-1'] }])
    expect(settleBulkHabitResolutions).not.toHaveBeenCalled()
    expect(onSuccess).toHaveBeenCalledOnce()
  })
})

describe('bulk move selection settlement', () => {
  it('moves three habits in one mutation without arming another confirmation', async () => {
    const { client, result, onSuccess, onPartialFailure } = renderBulkActions(new Set([MOVE_A, MOVE_B, MOVE_C]))
    await act(async () => { await result.current.confirmBulkMove([MOVE_A, MOVE_B, MOVE_C], MOVE_PARENT) })
    expect(sentBodies('POST', API.habits.bulkParent)).toEqual([{ habitIds: [MOVE_A, MOVE_B, MOVE_C], parentId: MOVE_PARENT }])
    expect(client.getQueryState(LIST_KEY)?.isInvalidated).toBe(true)
    expect(onSuccess).toHaveBeenCalledOnce()
    expect(onPartialFailure).not.toHaveBeenCalled()
    expect(result.current.showBulkDeleteConfirm).toBe(false)
  })

  it('retains only failed ids and returns the API reasons for an inline retry', async () => {
    queuedReplies.push(() => Response.json({ results: [
      { index: 0, habitId: MOVE_A, status: 'Success' },
      { index: 1, habitId: MOVE_B, status: 'Failed', error: 'Target no longer exists' },
    ] }))
    const { result, onSuccess, onPartialFailure } = renderBulkActions(new Set([MOVE_A, MOVE_B]))
    let response: Awaited<ReturnType<typeof result.current.confirmBulkMove>>
    await act(async () => { response = await result.current.confirmBulkMove([MOVE_A, MOVE_B], null) })
    expect(onPartialFailure).toHaveBeenCalledWith([MOVE_B])
    expect(onSuccess).not.toHaveBeenCalled()
    expect(response!.results[1]?.error).toBe('Target no longer exists')
  })

  it('keeps the selection when the request fails', async () => {
    queuedReplies.push(() => Response.json({ error: 'network' }, { status: 500 }))
    const { client, result, onSuccess, onPartialFailure } = renderBulkActions(new Set([MOVE_A]))
    await expect(result.current.confirmBulkMove([MOVE_A], null)).rejects.toThrow('network')
    expect(client.getQueryState(LIST_KEY)?.isInvalidated).toBe(false)
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onPartialFailure).not.toHaveBeenCalled()
  })
})

describe('useBulkActions motion of the group', () => {
  it.each(['log', 'skip', 'delete', 'move'] as const)('marks one bulk motion while the %s request runs and ends it after', async (action) => {
    useUIStore.setState({ bulkMotionGeneration: 0, bulkMotionActive: false })
    const seen: boolean[] = []
    queuedReplies.push(() => {
      seen.push(useUIStore.getState().bulkMotionActive)
      return Response.json(bulkSuccess([MOVE_A, MOVE_B], action === 'log'))
    })
    const { result } = renderBulkActions(new Set([MOVE_A, MOVE_B]))
    await act(async () => {
      if (action === 'log') await result.current.confirmBulkLog()
      else if (action === 'skip') await result.current.confirmBulkSkip()
      else if (action === 'delete') await result.current.confirmBulkDelete()
      else await result.current.confirmBulkMove([MOVE_A, MOVE_B], null)
    })
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(Boolean)).toBe(true)
    expect(useUIStore.getState()).toMatchObject({ bulkMotionGeneration: 1, bulkMotionActive: false })
  })
})
