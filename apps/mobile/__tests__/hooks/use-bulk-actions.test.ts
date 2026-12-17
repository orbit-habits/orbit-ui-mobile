import { i18n } from '@/lib/i18n'
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useBulkActions } from '@/hooks/use-bulk-actions'
import type { HabitListHandle } from '@/components/habit-list'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { useUIStore } from '@/stores/ui-store'

const TestRenderer = require('react-test-renderer')

const bulkDelete = { mutateAsync: vi.fn() }
const bulkLog = { mutateAsync: vi.fn() }
const bulkSkip = { mutateAsync: vi.fn() }
const bulkMove = { mutateAsync: vi.fn() }
const showToast = vi.fn()
const VIEWED_DATE = '2026-04-01'

afterEach(async () => { await i18n.changeLanguage('en') })

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>()
  return { ...actual, useTranslation: () => ({ t: i18n.t.bind(i18n) }) }
})

vi.mock('@/hooks/use-habits', () => ({
  useBulkDeleteHabits: () => bulkDelete,
  useBulkLogHabits: () => bulkLog,
  useBulkSkipHabits: () => bulkSkip,
  useBulkMoveHabitParent: () => bulkMove,
}))

vi.mock('@/hooks/use-bulk-delete-habits', () => {

return { useBulkDeleteHabits: () => bulkDelete }
})

vi.mock('@/hooks/use-bulk-log-habits', () => {

return { useBulkLogHabits: () => bulkLog }
})

vi.mock('@/hooks/use-bulk-skip-habits', () => {

return { useBulkSkipHabits: () => bulkSkip }
})

vi.mock('@/hooks/use-bulk-move-habit-parent', () => {

return { useBulkMoveHabitParent: () => bulkMove }
})

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showToast }),
}))

type BulkActions = ReturnType<typeof useBulkActions>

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
  const captured: { current: BulkActions | null } = { current: null }
  function Probe() {
    captured.current = useBulkActions({
      selectedHabitIds,
      selectedDateStr: VIEWED_DATE,
      completionReadOnly: currentCompletionReadOnly,
      accountTimeZone,
      habitsById: currentHabitsById,
      habitListRef,
      onSuccess,
      onPartialFailure,
    })
    React.useLayoutEffect(() => {
      if (currentCompletionReadOnly) onReadOnlyCommit?.()
    })
    return null
  }
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => {
    tree = TestRenderer.create(React.createElement(Probe))
  })
  return {
    captured, onSuccess, onPartialFailure, settleBulkHabitResolutions, habitListRef,
    setHabitsById(value: Map<string, NormalizedHabit>) {
      currentHabitsById = value
      TestRenderer.act(() => tree.update(React.createElement(Probe)))
    },
    setCompletionReadOnly(value: boolean) {
      currentCompletionReadOnly = value
      TestRenderer.act(() => tree.update(React.createElement(Probe)))
    },
  }
}

function bulkSuccess(ids: string[]) {
  return { results: ids.map((habitId) => ({ habitId, status: 'Success' as const })) }
}

describe('useBulkActions replay acknowledgement', () => {
  it.each([false, true])('excludes General habits from bulk Skip, mixed=%s', async (mixed) => {
    bulkSkip.mutateAsync.mockResolvedValue(bulkSuccess(['daily']))
    const general = createMockHabit({ id: 'general', isGeneral: true, frequencyUnit: null })
    const daily = createMockHabit({ id: 'daily' })
    const habits = mixed ? [general, daily] : [general]
    const { captured } = renderBulkActions(new Set(habits.map(habit => habit.id)), false,
      new Map(habits.map(habit => [habit.id, habit])))
    await TestRenderer.act(async () => { await captured.current!.confirmBulkSkip() })
    if (mixed) expect(bulkSkip.mutateAsync).toHaveBeenCalledWith([{ habitId: 'daily', date: VIEWED_DATE }])
    else expect(bulkSkip.mutateAsync).not.toHaveBeenCalled()
    expect(captured.current!.skippableCount).toBe(mixed ? 1 : 0)
  })

  it.each([false, true])('excludes a selected General habit missing after search from bulk Skip, mixed=%s', async (mixed) => {
    const general = createMockHabit({ id: 'general', isGeneral: true, frequencyUnit: null })
    const daily = createMockHabit({ id: 'daily' })
    const habits = mixed ? [general, daily] : [general]
    bulkSkip.mutateAsync.mockResolvedValue(bulkSuccess(['daily']))
    const { captured, setHabitsById } = renderBulkActions(new Set(habits.map(habit => habit.id)), false,
      new Map(habits.map(habit => [habit.id, habit])))

    TestRenderer.act(() => { setHabitsById(new Map(mixed ? [[daily.id, daily]] : [])) })

    expect(captured.current!.skippableCount).toBe(mixed ? 1 : 0)
    await TestRenderer.act(async () => { await captured.current!.confirmBulkSkip() })
    if (mixed) expect(bulkSkip.mutateAsync).toHaveBeenCalledExactlyOnceWith([{ habitId: 'daily', date: VIEWED_DATE }])
    else expect(bulkSkip.mutateAsync).not.toHaveBeenCalled()
  })

  beforeEach(() => {
    bulkLog.mutateAsync.mockReset()
    bulkSkip.mutateAsync.mockReset()
  })

  it.each([
    ['log', bulkLog, 'confirmBulkLog'],
    ['skip', bulkSkip, 'confirmBulkSkip'],
  ] as const)('keeps queued bulk %s pending until the server confirms it', async (
    mode, mutation, action,
  ) => {
    mutation.mutateAsync.mockResolvedValueOnce({
      queuedIds: ['child'],
      results: [{ index: 0, status: 'Success', habitId: 'child' }],
    })
    const { captured, habitListRef } = renderBulkActions(new Set(['child']))

    await TestRenderer.act(async () => { await captured.current![action]() })

    expect(mutation.mutateAsync).toHaveBeenCalledWith([
      { habitId: 'child', date: VIEWED_DATE },
    ])
    expect(habitListRef.current?.settleBulkHabitResolutions).not.toHaveBeenCalled()
  })

  it('settles only accepted bulk log items', async () => {
    bulkLog.mutateAsync.mockResolvedValueOnce({ results: [
      { index: 0, status: 'Success', habitId: 'accepted' },
      { index: 1, status: 'Failed', habitId: 'rejected' },
    ] })
    const { captured, habitListRef } = renderBulkActions(new Set(['accepted', 'rejected']))

    await TestRenderer.act(async () => { await captured.current!.confirmBulkLog() })

    expect(habitListRef.current?.settleBulkHabitResolutions).toHaveBeenCalledWith(
      [{ habitId: 'accepted', mode: 'log' }], VIEWED_DATE, false,
    )
  })
})

describe('useBulkActions confirmBulkDelete', () => {
  beforeEach(() => {
    showToast.mockReset()
    bulkDelete.mutateAsync.mockReset().mockResolvedValue(bulkSuccess(['h-1', 'h-2']))
  })

  it('deletes the selected habits then closes the confirm and reports success', async () => {
    const { captured, onSuccess } = renderBulkActions(new Set(['h-1', 'h-2']))

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkDelete()
    })

    expect(bulkDelete.mutateAsync).toHaveBeenCalledWith(['h-1', 'h-2'])
    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(captured.current!.showBulkDeleteConfirm).toBe(false)
  })

  it('sends only selected habits when deleting a parent with an excluded child', async () => {
    const habits = [
      createMockHabit({ id: 'parent', parentId: null }),
      createMockHabit({ id: 'child-a', parentId: 'parent' }),
      createMockHabit({ id: 'child-b', parentId: 'parent' }),
    ]
    const { captured } = renderBulkActions(
      new Set(['parent', 'child-b']),
      false,
      new Map(habits.map((habit) => [habit.id, habit])),
    )

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkDelete()
    })

    expect(bulkDelete.mutateAsync).toHaveBeenCalledWith(['parent', 'child-b'])
  })

  it('is a no-op when nothing is selected', async () => {
    const { captured, onSuccess } = renderBulkActions(new Set())

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkDelete()
    })

    expect(bulkDelete.mutateAsync).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('keeps the confirmation and selection when an offline delete is refused', async () => {
    bulkDelete.mutateAsync.mockResolvedValueOnce({
      results: [],
      offlineFailureIds: ['h-1'],
    })
    const { captured, onSuccess, settleBulkHabitResolutions } = renderBulkActions(new Set(['h-1']))

    TestRenderer.act(() => {
      captured.current!.setShowBulkDeleteConfirm(true)
    })
    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkDelete()
    })

    expect(onSuccess).not.toHaveBeenCalled()
    expect(settleBulkHabitResolutions).not.toHaveBeenCalled()
    expect(captured.current!.showBulkDeleteConfirm).toBe(true)
    expect(showToast).toHaveBeenCalledWith({
      kind: 'neutral',
      message: 'Nothing changed because your device is offline.',
    })
  })

  it('closes after an ambiguous delete and refreshes without offering a retry', async () => {
    bulkDelete.mutateAsync.mockResolvedValueOnce({
      results: [],
      ambiguousIds: ['h-1'],
      offlineFailureIds: [],
    })
    const { captured, onSuccess } = renderBulkActions(new Set(['h-1']))

    TestRenderer.act(() => {
      captured.current!.setShowBulkDeleteConfirm(true)
    })
    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkDelete()
    })

    expect(onSuccess).toHaveBeenCalledTimes(1)
    expect(captured.current!.showBulkDeleteConfirm).toBe(false)
    expect(showToast).toHaveBeenCalledWith({
      kind: 'neutral',
      message: 'The connection dropped. The list was refreshed.',
    })
    expect(showToast.mock.calls[0]?.[0]?.onAction).toBeUndefined()
  })
})

describe('useBulkActions reversibility boundary', () => {
  beforeEach(() => {
    showToast.mockReset()
    bulkDelete.mutateAsync.mockReset().mockResolvedValue(bulkSuccess(['h-1']))
    bulkLog.mutateAsync.mockReset().mockResolvedValue(bulkSuccess(['h-1', 'h-2']))
    bulkSkip.mutateAsync.mockReset().mockResolvedValue(bulkSuccess(['h-1', 'h-2']))
  })

  it.each([
    ['log', bulkLog, 'confirmBulkLog'],
    ['skip', bulkSkip, 'confirmBulkSkip'],
  ] as const)('preserves offline-refused and queued rows across repeated subset %s retries', async (_mode, mutation, action) => {
    mutation.mutateAsync.mockResolvedValueOnce({
      results: [
        { habitId: 'permanent', status: 'Failed', errorCode: 'HABIT_NOT_YET_DUE' },
        { habitId: 'transient', status: 'Failed', errorCode: 'CONCURRENT_UPDATE_CONFLICT' },
        { habitId: 'queued', status: 'Success' },
      ],
      offlineFailureIds: ['offline-refused'], queuedIds: ['queued'],
    }).mockResolvedValueOnce({ results: [
      { habitId: 'transient', status: 'Failed', errorCode: 'MUTATION_FAILED' },
    ] }).mockResolvedValueOnce(bulkSuccess(['transient']))
    const { captured, onPartialFailure, onSuccess, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['permanent', 'transient', 'offline-refused', 'queued']),
    )
    await TestRenderer.act(async () => { await captured.current![action]() })
    expect(onPartialFailure).toHaveBeenLastCalledWith(['transient', 'offline-refused', 'queued'])
    expect(settleBulkHabitResolutions).not.toHaveBeenCalled()
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const toast = showToast.mock.calls.at(-1)![0] as { onAction: () => void }
      await TestRenderer.act(async () => { toast.onAction(); await Promise.resolve() })
      expect(mutation.mutateAsync).toHaveBeenLastCalledWith([{ habitId: 'transient', date: VIEWED_DATE }])
      expect(onPartialFailure).toHaveBeenLastCalledWith(attempt === 0
        ? ['transient', 'offline-refused', 'queued'] : ['offline-refused', 'queued'])
      expect(onSuccess).not.toHaveBeenCalled()
    }
  })

  it.each([
    { locale: 'en', reason: 'This habit is not due yet on that date.', message: '2 selected rows could not be updated.' },
    { locale: 'pt-BR', reason: 'Este hábito ainda não está disponível nessa data.', message: 'Não foi possível atualizar 2 linhas selecionadas.' },
  ])('retries only transient rows from a mixed skip and explains the permanent reason in $locale', async ({ locale, reason, message }) => {
    await i18n.changeLanguage(locale)
    bulkSkip.mutateAsync.mockResolvedValueOnce({ results: [
      { index: 0, status: 'Failed', habitId: 'permanent', error: 'Not due', errorCode: 'HABIT_NOT_YET_DUE' },
      { index: 1, status: 'Failed', habitId: 'retry-a', error: 'Conflict', errorCode: 'CONCURRENT_UPDATE_CONFLICT' },
      { index: 2, status: 'Failed', habitId: 'retry-b', error: 'Server failed', errorCode: 'MUTATION_FAILED' },
      { index: 3, status: 'Success', habitId: 'done', error: null, errorCode: null },
    ] }).mockResolvedValueOnce(bulkSuccess(['retry-a', 'retry-b']))
    const { captured, onPartialFailure, onSuccess, settleBulkHabitResolutions } = renderBulkActions(new Set(['permanent', 'retry-a', 'retry-b', 'done']))
    await TestRenderer.act(async () => { await captured.current!.confirmBulkSkip() })
    expect(onPartialFailure).toHaveBeenCalledWith(['retry-a', 'retry-b'])
    expect(settleBulkHabitResolutions).toHaveBeenCalledWith([{ habitId: 'done', mode: 'skip' }], VIEWED_DATE, false)
    expect(showToast.mock.calls[0]?.[0]?.message).toBe(`${reason}\n${message}`)
    const retry = showToast.mock.calls[0]?.[0]?.onAction as (() => void)
    await TestRenderer.act(async () => { retry(); await Promise.resolve() })
    expect(bulkSkip.mutateAsync).toHaveBeenLastCalledWith([
      { habitId: 'retry-a', date: VIEWED_DATE }, { habitId: 'retry-b', date: VIEWED_DATE },
    ])
    expect(onSuccess).toHaveBeenCalledOnce()
  })

  it.each([
    { locale: 'en', reason: 'This habit is already done for that date.' },
    { locale: 'pt-BR', reason: 'Este hábito já foi feito nessa data.' },
  ])('clears a permanently rejected skip and explains it without Retry in $locale', async ({ locale, reason }) => {
    await i18n.changeLanguage(locale)
    bulkSkip.mutateAsync.mockResolvedValueOnce({ results: [
      { index: 0, status: 'Failed', habitId: 'h-1', error: 'Already completed', errorCode: 'HABIT_ALREADY_COMPLETED' },
    ] })
    const { captured, onSuccess, onPartialFailure } = renderBulkActions(new Set(['h-1']))
    await TestRenderer.act(async () => { await captured.current!.confirmBulkSkip() })
    expect(onSuccess).toHaveBeenCalledOnce()
    expect(onPartialFailure).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith({ kind: 'neutral', message: reason })
    await i18n.changeLanguage('en')
  })

  it.each([
    { locale: 'en', message: '1 selected row could not be updated.' },
    { locale: 'pt-BR', message: 'Não foi possível atualizar 1 linha selecionada.' },
  ])('keeps only transient skip failures selected with a singular Retry message in $locale', async ({ locale, message }) => {
    await i18n.changeLanguage(locale)
    bulkSkip.mutateAsync.mockResolvedValueOnce({ results: [
      { index: 0, status: 'Success', habitId: 'h-1', error: null, errorCode: null },
      { index: 1, status: 'Failed', habitId: 'h-2', error: 'Mutation failed', errorCode: 'MUTATION_FAILED' },
    ] }).mockResolvedValueOnce(bulkSuccess(['h-2']))
    const { captured, onSuccess, onPartialFailure } = renderBulkActions(new Set(['h-1', 'h-2']))
    await TestRenderer.act(async () => { await captured.current!.confirmBulkSkip() })
    expect(onPartialFailure).toHaveBeenCalledWith(['h-2'])
    expect(onSuccess).not.toHaveBeenCalled()
    expect(showToast.mock.calls[0]?.[0]?.message).toBe(message)
    const retry = showToast.mock.calls[0]?.[0]?.onAction as (() => void)
    expect(retry).toBeTypeOf('function')
    await TestRenderer.act(async () => { retry(); await Promise.resolve() })
    expect(bulkSkip.mutateAsync).toHaveBeenLastCalledWith([{ habitId: 'h-2', date: VIEWED_DATE }])
    await i18n.changeLanguage('en')
  })

  it.each([
    ['log', bulkLog, 'confirmBulkLog'],
    ['skip', bulkSkip, 'confirmBulkSkip'],
  ] as const)('blocks bulk %s after account midnight without a rerender', async (_name, mutation, action) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-09T09:59:00Z'))
    const { captured } = renderBulkActions(new Set(['h-1']), false, undefined, undefined, 'Pacific/Honolulu')
    vi.setSystemTime(new Date('2026-04-09T10:01:00Z'))
    try {
      await TestRenderer.act(async () => { await captured.current![action]() })
      expect(mutation.mutateAsync).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('skips the selection on the viewed historical date with no confirmation state to clear', async () => {
    const { captured, onSuccess, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['h-1', 'h-2']),
    )

    expect(Object.keys(captured.current!)).not.toContain('showBulkSkipConfirm')

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkSkip()
    })

    expect(bulkSkip.mutateAsync).toHaveBeenCalledWith([
      { habitId: 'h-1', date: VIEWED_DATE },
      { habitId: 'h-2', date: VIEWED_DATE },
    ])
    expect(settleBulkHabitResolutions).toHaveBeenCalledWith([
      { habitId: 'h-1', mode: 'skip' },
      { habitId: 'h-2', mode: 'skip' },
    ], VIEWED_DATE, false)
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it('logs the selection on the viewed historical date with no confirmation state to clear', async () => {
    const { captured, onSuccess, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['h-1', 'h-2']),
    )

    expect(Object.keys(captured.current!)).not.toContain('showBulkLogConfirm')

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkLog()
    })

    expect(bulkLog.mutateAsync).toHaveBeenCalledWith([
      { habitId: 'h-1', date: VIEWED_DATE },
      { habitId: 'h-2', date: VIEWED_DATE },
    ])
    expect(settleBulkHabitResolutions).toHaveBeenCalledWith([
      { habitId: 'h-1', mode: 'log' },
      { habitId: 'h-2', mode: 'log' },
    ], VIEWED_DATE, false)
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['log', bulkLog, 'confirmBulkLog', 'log'],
    ['skip', bulkSkip, 'confirmBulkSkip', 'skip'],
  ] as const)('keeps a delayed bulk %s result on its mutation date', async (
    _name,
    mutation,
    action,
    mode,
  ) => {
    let resolveRequest!: (value: ReturnType<typeof bulkSuccess>) => void
    mutation.mutateAsync.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRequest = resolve
    }))
    const settleBulkHabitResolutions = vi.fn()
    const habitListRef = {
      current: { settleBulkHabitResolutions },
    } as unknown as React.RefObject<HabitListHandle | null>
    const captured: { current: BulkActions | null } = { current: null }
    let viewedDate = VIEWED_DATE
    function Probe() {
      captured.current = useBulkActions({
        selectedHabitIds: new Set(['h-1']),
        selectedDateStr: viewedDate,
        completionReadOnly: false,
        habitsById: new Map([['h-1', createMockHabit({ id: 'h-1' })]]),
        habitListRef,
        onSuccess: vi.fn(),
        onPartialFailure: vi.fn(),
      })
      return null
    }
    let renderer!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(Probe)) })

    let request!: Promise<void>
    TestRenderer.act(() => { request = captured.current![action]() })
    viewedDate = '2026-04-02'
    TestRenderer.act(() => { renderer.update(React.createElement(Probe)) })
    await TestRenderer.act(async () => {
      resolveRequest(bulkSuccess(['h-1']))
      await request
    })

    expect(mutation.mutateAsync).toHaveBeenCalledWith([{ habitId: 'h-1', date: VIEWED_DATE }])
    expect(settleBulkHabitResolutions).toHaveBeenCalledWith(
      [{ habitId: 'h-1', mode }],
      VIEWED_DATE, false,
    )
  })

  it.each([
    ['log', bulkLog, 'confirmBulkLog'],
    ['skip', bulkSkip, 'confirmBulkSkip'],
  ] as const)('preserves the new date selection when delayed bulk %s completes', async (
    mode,
    mutation,
    action,
  ) => {
    let resolveRequest!: (value: ReturnType<typeof bulkSuccess>) => void
    mutation.mutateAsync.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRequest = resolve
    }))
    let viewedDate = VIEWED_DATE
    let selection = new Set(['h-1'])
    const onSuccess = vi.fn(() => { selection = new Set() })
    const onPartialFailure = vi.fn((ids: string[]) => { selection = new Set(ids) })
    const settleBulkHabitResolutions = vi.fn()
    const habitListRef = {
      current: { settleBulkHabitResolutions },
    } as unknown as React.RefObject<HabitListHandle | null>
    const captured: { current: BulkActions | null } = { current: null }
    function Probe() {
      captured.current = useBulkActions({
        selectedHabitIds: selection,
        selectedDateStr: viewedDate,
        completionReadOnly: false,
        habitsById: new Map([['h-1', createMockHabit({ id: 'h-1' })]]),
        habitListRef,
        onSuccess,
        onPartialFailure,
      })
      return null
    }
    let renderer!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(Probe)) })

    let request!: Promise<void>
    TestRenderer.act(() => { request = captured.current![action]() })
    viewedDate = '2026-04-02'
    selection = new Set(['h-2'])
    TestRenderer.act(() => { renderer.update(React.createElement(Probe)) })
    await TestRenderer.act(async () => {
      resolveRequest(bulkSuccess(['h-1']))
      await request
    })

    expect(settleBulkHabitResolutions).toHaveBeenCalledWith(
      [{ habitId: 'h-1', mode }], VIEWED_DATE, false,
    )
    expect(selection).toEqual(new Set(['h-2']))
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onPartialFailure).not.toHaveBeenCalled()
    expect(showToast).not.toHaveBeenCalled()
  })

  it.each([
    ['log', bulkLog, 'confirmBulkLog'],
    ['skip', bulkSkip, 'confirmBulkSkip'],
  ] as const)('does not select old failed bulk %s rows on the new date', async (
    _name,
    mutation,
    action,
  ) => {
    let resolveRequest!: (value: { results: { habitId: string; status: string }[] }) => void
    mutation.mutateAsync.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRequest = resolve
    }))
    let viewedDate = VIEWED_DATE
    let selection = new Set(['h-1'])
    const onSuccess = vi.fn(() => { selection = new Set() })
    const onPartialFailure = vi.fn((ids: string[]) => { selection = new Set(ids) })
    const habitListRef = {
      current: { settleBulkHabitResolutions: vi.fn() },
    } as unknown as React.RefObject<HabitListHandle | null>
    const captured: { current: BulkActions | null } = { current: null }
    function Probe() {
      captured.current = useBulkActions({
        selectedHabitIds: selection,
        selectedDateStr: viewedDate,
        completionReadOnly: false,
        habitsById: new Map([['h-1', createMockHabit({ id: 'h-1' })]]),
        habitListRef,
        onSuccess,
        onPartialFailure,
      })
      return null
    }
    let renderer!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { renderer = TestRenderer.create(React.createElement(Probe)) })

    let request!: Promise<void>
    TestRenderer.act(() => { request = captured.current![action]() })
    viewedDate = '2026-04-02'
    selection = new Set(['h-2'])
    TestRenderer.act(() => { renderer.update(React.createElement(Probe)) })
    await TestRenderer.act(async () => {
      resolveRequest({ results: [{ habitId: 'h-1', status: 'Failed' }] })
      await request
    })

    expect(selection).toEqual(new Set(['h-2']))
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onPartialFailure).not.toHaveBeenCalled()
    expect(showToast).not.toHaveBeenCalled()
  })

  it.each([
    ['log', bulkLog, 'confirmBulkLog'],
    ['skip', bulkSkip, 'confirmBulkSkip'],
  ] as const)('keeps the selection and reports an offline bulk %s refusal', async (
    _mode,
    mutation,
    action,
  ) => {
    mutation.mutateAsync.mockResolvedValueOnce({
      results: [],
      offlineFailureIds: ['h-1', 'h-2'],
    })
    const { captured, onSuccess, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['h-1', 'h-2']),
    )

    await TestRenderer.act(async () => {
      await captured.current![action]()
    })

    expect(onSuccess).not.toHaveBeenCalled()
    expect(settleBulkHabitResolutions).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith({
      kind: 'neutral',
      message: 'Nothing changed because your device is offline.',
    })
  })

  it.each([
    ['log', bulkLog, 'confirmBulkLog'],
    ['skip', bulkSkip, 'confirmBulkSkip'],
  ] as const)('retains an ambiguous bulk %s and offers a retry', async (
    _mode,
    mutation,
    action,
  ) => {
    mutation.mutateAsync.mockResolvedValueOnce({
      results: [],
      ambiguousIds: ['h-1', 'h-2'],
      offlineFailureIds: [],
    })
    const { captured, onSuccess, onPartialFailure, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['h-1', 'h-2']),
    )

    await TestRenderer.act(async () => {
      await captured.current![action]()
    })

    expect(settleBulkHabitResolutions).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onPartialFailure).toHaveBeenCalledWith(['h-1', 'h-2'])
    expect(showToast).toHaveBeenCalledWith({
      kind: 'neutral',
      message: 'The connection was interrupted. Try again to finish updating your selection.',
      actionLabel: 'Retry failed only',
      onAction: expect.any(Function),
    })

  })

  it('keeps the confirmation for the irreversible bulk delete', async () => {
    const { captured } = renderBulkActions(new Set(['h-1']))

    expect(captured.current!.showBulkDeleteConfirm).toBe(false)

    TestRenderer.act(() => {
      captured.current!.setShowBulkDeleteConfirm(true)
    })
    expect(captured.current!.showBulkDeleteConfirm).toBe(true)
    expect(bulkDelete.mutateAsync).not.toHaveBeenCalled()

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkDelete()
    })
    expect(bulkDelete.mutateAsync).toHaveBeenCalledWith(['h-1'])
    expect(captured.current!.showBulkDeleteConfirm).toBe(false)
  })

  it('retries only failed rows and keeps them selected', async () => {
    bulkSkip.mutateAsync
      .mockResolvedValueOnce({
        results: [
          { habitId: 'h-1', status: 'Success' },
          { habitId: 'h-2', status: 'Failed' },
        ],
      })
      .mockResolvedValueOnce(bulkSuccess(['h-2']))
    const { captured, onPartialFailure } = renderBulkActions(new Set(['h-1', 'h-2']))

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkSkip()
    })

    expect(onPartialFailure).toHaveBeenCalledWith(['h-2'])
    const retry = showToast.mock.calls[0]?.[0]?.onAction as (() => void) | undefined
    expect(retry).toBeTypeOf('function')
    await TestRenderer.act(async () => {
      retry?.()
      await Promise.resolve()
    })
    expect(bulkSkip.mutateAsync).toHaveBeenLastCalledWith([
      { habitId: 'h-2', date: VIEWED_DATE },
    ])
  })

  it.each(['log', 'skip'] as const)('refuses a queued %s retry after rollover', async (action) => {
    const mutation = action === 'log' ? bulkLog.mutateAsync : bulkSkip.mutateAsync
    mutation.mockResolvedValueOnce({ results: [{ habitId: 'h-1', status: 'Failed' }] })
    const { captured, setCompletionReadOnly } = renderBulkActions(new Set(['h-1']))
    await TestRenderer.act(async () => {
      if (action === 'log') await captured.current!.confirmBulkLog()
      else await captured.current!.confirmBulkSkip()
    })
    const retry = showToast.mock.calls[0]?.[0]?.onAction as (() => void) | undefined
    expect(retry).toBeTypeOf('function')
    setCompletionReadOnly(true)
    await TestRenderer.act(async () => {
      retry?.()
      await Promise.resolve()
    })
    expect(mutation).toHaveBeenCalledTimes(1)
  })

  it.each(['log', 'skip'] as const)('refuses a queued %s retry before passive effects after rollover', async (action) => {
    const mutation = action === 'log' ? bulkLog.mutateAsync : bulkSkip.mutateAsync
    mutation.mockResolvedValueOnce({ results: [{ habitId: 'h-1', status: 'Failed' }] })
    const retry = { current: undefined as (() => void) | undefined }
    const { captured, setCompletionReadOnly } = renderBulkActions(
      new Set(['h-1']), false, undefined, () => retry.current?.(),
    )
    await TestRenderer.act(async () => {
      if (action === 'log') await captured.current!.confirmBulkLog()
      else await captured.current!.confirmBulkSkip()
    })
    retry.current = showToast.mock.calls[0]?.[0]?.onAction as (() => void) | undefined
    expect(retry.current).toBeTypeOf('function')
    setCompletionReadOnly(true)
    expect(mutation).toHaveBeenCalledTimes(1)
  })

  it('sends every selected habit to bulk delete', async () => {
    const habitsById = new Map<string, NormalizedHabit>([
      ['parent', { id: 'parent', parentId: null } as NormalizedHabit],
      ['child', { id: 'child', parentId: 'parent' } as NormalizedHabit],
    ])
    const { captured } = renderBulkActions(
      new Set(['parent', 'child']),
      false,
      habitsById,
    )

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkDelete()
    })

    expect(bulkDelete.mutateAsync).toHaveBeenCalledWith(['parent', 'child'])
  })

  it('refuses completion but allows deletion on an old date', async () => {
    const { captured, onSuccess, settleBulkHabitResolutions } = renderBulkActions(
      new Set(['h-1']),
      true,
    )

    await TestRenderer.act(async () => {
      await captured.current!.confirmBulkLog()
      await captured.current!.confirmBulkSkip()
      await captured.current!.confirmBulkDelete()
    })

    expect(bulkLog.mutateAsync).not.toHaveBeenCalled()
    expect(bulkSkip.mutateAsync).not.toHaveBeenCalled()
    expect(bulkDelete.mutateAsync).toHaveBeenCalledWith(['h-1'])
    expect(settleBulkHabitResolutions).not.toHaveBeenCalled()
    expect(onSuccess).toHaveBeenCalledOnce()
  })
})

describe('bulk move selection settlement', () => {
  it('moves three habits in one mutation without arming another confirmation', async () => {
    bulkMove.mutateAsync.mockResolvedValue(bulkSuccess(['a', 'b', 'c']))
    const { captured, onSuccess, onPartialFailure } = renderBulkActions(new Set(['a', 'b', 'c']))
    await TestRenderer.act(async () => { await captured.current!.confirmBulkMove(['a', 'b', 'c'], 'parent') })
    expect(bulkMove.mutateAsync).toHaveBeenCalledExactlyOnceWith({ habitIds: ['a', 'b', 'c'], parentId: 'parent' })
    expect(onSuccess).toHaveBeenCalledOnce()
    expect(onPartialFailure).not.toHaveBeenCalled()
    expect(captured.current!.showBulkDeleteConfirm).toBe(false)
  })

  it('retains only failed ids and returns the API reasons for an inline retry', async () => {
    bulkMove.mutateAsync.mockResolvedValue({ results: [
      { habitId: 'a', status: 'Success' }, { habitId: 'b', status: 'Failed', error: 'Target no longer exists' },
    ] })
    const { captured, onSuccess, onPartialFailure } = renderBulkActions(new Set(['a', 'b']))
    let response: Awaited<ReturnType<ReturnType<typeof useBulkActions>['confirmBulkMove']>>
    await TestRenderer.act(async () => { response = await captured.current!.confirmBulkMove(['a', 'b'], null) })
    expect(onPartialFailure).toHaveBeenCalledWith(['b'])
    expect(onSuccess).not.toHaveBeenCalled()
    expect(response!.results[1]?.error).toBe('Target no longer exists')
  })

  it('keeps the selection when the request fails', async () => {
    bulkMove.mutateAsync.mockRejectedValue(new Error('network'))
    const { captured, onSuccess, onPartialFailure } = renderBulkActions(new Set(['a']))
    await expect(captured.current!.confirmBulkMove(['a'], null)).rejects.toThrow('network')
    expect(onSuccess).not.toHaveBeenCalled()
    expect(onPartialFailure).not.toHaveBeenCalled()
  })
})

describe('useBulkActions motion of the group', () => {
  it.each(['log', 'skip', 'delete', 'move'] as const)('marks one bulk motion while the %s request runs and ends it after', async (action) => {
    useUIStore.setState({ bulkMotionGeneration: 0, bulkMotionActive: false })
    const seen: boolean[] = []
    const capture = () => { seen.push(useUIStore.getState().bulkMotionActive); return Promise.resolve(bulkSuccess(['a', 'b'])) }
    bulkLog.mutateAsync.mockImplementation(capture)
    bulkSkip.mutateAsync.mockImplementation(capture)
    bulkDelete.mutateAsync.mockImplementation(capture)
    bulkMove.mutateAsync.mockImplementation(capture)
    const { captured } = renderBulkActions(new Set(['a', 'b']))
    await TestRenderer.act(async () => {
      if (action === 'log') await captured.current!.confirmBulkLog()
      else if (action === 'skip') await captured.current!.confirmBulkSkip()
      else if (action === 'delete') await captured.current!.confirmBulkDelete()
      else await captured.current!.confirmBulkMove(['a', 'b'], null)
    })
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(Boolean)).toBe(true)
    expect(useUIStore.getState()).toMatchObject({ bulkMotionGeneration: 1, bulkMotionActive: false })
  })
})
