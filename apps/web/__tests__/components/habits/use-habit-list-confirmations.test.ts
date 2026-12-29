import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { createHabitListSubHabitActions, useHabitListConfirmations } from '@/components/habits/use-habit-list-confirmations'

import { useAppToastStore } from '@/stores/app-toast-store'

const captureException = vi.hoisted(() => vi.fn())

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@sentry/nextjs', () => ({ captureException }))

function buildQueries(overrides: { deleteResult?: Promise<unknown>; duplicateResult?: Promise<unknown>; habits?: ReturnType<typeof createMockHabit>[] } = {}) {
  const habits = overrides.habits ?? []
  const deleteMutate = vi.fn().mockReturnValue(overrides.deleteResult ?? Promise.resolve())
  const duplicateMutate = vi.fn().mockReturnValue(overrides.duplicateResult ?? Promise.resolve())
  const queries = {
    habitsById: new Map(habits.map((habit) => [habit.id, habit])),
    childrenByParent: new Map(),
    deleteHabitMut: { mutateAsync: deleteMutate },
    duplicateHabitMut: { mutateAsync: duplicateMutate },
  } as unknown as Parameters<typeof useHabitListConfirmations>[0]
  return { queries, deleteMutate, duplicateMutate }
}

describe('useHabitListConfirmations', () => {
  it('reports a failed duplicate to Sentry and closes the confirmation', async () => {
    const failure = new Error('duplicate failed')
    const { queries } = buildQueries({ duplicateResult: Promise.reject(failure) })
    const { result } = renderHook(() => useHabitListConfirmations(queries))

    act(() => result.current.promptDuplicate(createMockHabit()))
    await act(() => result.current.confirmDuplicate())

    expect(captureException).toHaveBeenCalledWith(failure)
    expect(result.current.habitToDuplicate).toBeNull()
  })

  it('says that the copy failed, and keeps the question of a second habit open while the first copy runs', async () => {
    let fail!: (error: Error) => void
    const { queries } = buildQueries({ duplicateResult: new Promise((_, reject) => { fail = reject }) })
    const { result } = renderHook(() => useHabitListConfirmations(queries))
    const second = createMockHabit({ id: 'second' })

    act(() => result.current.promptDuplicate(createMockHabit({ id: 'first' })))
    let done!: Promise<void>
    act(() => { done = result.current.confirmDuplicate() })
    act(() => result.current.promptDuplicate(second))
    await act(async () => { fail(new Error('duplicate failed')); await done })

    expect(result.current.habitToDuplicate).toBe(second)
    expect(JSON.stringify(useAppToastStore.getState())).toContain('habits.errors.duplicateFailed')
  })

  it('duplicates the chosen habit and closes the confirmation with no report', async () => {
    captureException.mockClear()
    const habit = createMockHabit()
    const { queries, duplicateMutate } = buildQueries()
    const { result } = renderHook(() => useHabitListConfirmations(queries))

    act(() => result.current.promptDuplicate(habit))
    await act(() => result.current.confirmDuplicate())

    expect(duplicateMutate).toHaveBeenCalledWith(habit.id)
    expect(captureException).not.toHaveBeenCalled()
    expect(result.current.habitToDuplicate).toBeNull()
  })

  it('does nothing when no duplicate or delete is pending', async () => {
    const { queries, deleteMutate, duplicateMutate } = buildQueries()
    const { result } = renderHook(() => useHabitListConfirmations(queries))

    await act(() => result.current.confirmDuplicate())
    await act(() => result.current.confirmDelete())

    expect(duplicateMutate).not.toHaveBeenCalled()
    expect(deleteMutate).not.toHaveBeenCalled()
    expect(result.current.deleteConfirmation).toEqual({ name: '', descendantCount: 0 })
  })

  it('prompts, deletes and releases the pending flag', async () => {
    const habit = createMockHabit({ title: 'Read' })
    const { queries, deleteMutate } = buildQueries({ habits: [habit] })
    const { result } = renderHook(() => useHabitListConfirmations(queries))

    act(() => result.current.promptDelete(habit.id))
    expect(result.current.showDeleteConfirm).toBe(true)
    expect(result.current.deleteConfirmation.name).toBe('Read')

    await act(() => result.current.confirmDelete())

    expect(deleteMutate).toHaveBeenCalledWith(habit.id)
    expect(result.current.showDeleteConfirm).toBe(false)
    expect(result.current.deletePending).toBe(false)
  })

  it('releases the pending flag when the delete fails and sends nothing to Sentry', async () => {
    captureException.mockClear()
    const habit = createMockHabit()
    const { queries } = buildQueries({ habits: [habit], deleteResult: Promise.reject(new Error('delete failed')) })
    const { result } = renderHook(() => useHabitListConfirmations(queries))

    act(() => result.current.promptDelete(habit.id))
    await act(() => result.current.confirmDelete())

    expect(result.current.deletePending).toBe(false)
    expect(captureException).not.toHaveBeenCalled()
  })

  it('closes and cancels the delete and duplicate confirmations', () => {
    const habit = createMockHabit()
    const { queries } = buildQueries({ habits: [habit] })
    const { result } = renderHook(() => useHabitListConfirmations(queries))

    act(() => result.current.promptDelete(habit.id))
    act(() => result.current.closeDelete())
    expect(result.current.deleteConfirmation).toEqual({ name: '', descendantCount: 0 })

    act(() => result.current.promptDelete(habit.id))
    act(() => result.current.cancelDelete())
    expect(result.current.showDeleteConfirm).toBe(false)

    act(() => result.current.promptDuplicate(habit))
    act(() => result.current.cancelDuplicate())
    expect(result.current.habitToDuplicate).toBeNull()
  })
})

describe('createHabitListSubHabitActions', () => {
  function buildContext(overrides: { isOnline?: boolean; collapsed?: boolean } = {}) {
    return {
      isOnline: overrides.isOnline ?? true,
      collapsedIds: new Set(overrides.collapsed ? ['parent'] : []),
      setRefusedSubHabitParentId: vi.fn(),
      toggleExpand: vi.fn(),
      setSubHabitParent: vi.fn(),
      setShowSubHabitModal: vi.fn(),
    }
  }

  it('refuses the parent while offline', () => {
    const context = buildContext({ isOnline: false })
    createHabitListSubHabitActions(context).startAddSubHabit(createMockHabit({ id: 'parent' }))

    expect(context.setRefusedSubHabitParentId).toHaveBeenCalledWith('parent')
    expect(context.setShowSubHabitModal).not.toHaveBeenCalled()
  })

  it('expands a collapsed parent and opens the sub-habit form', () => {
    const context = buildContext({ collapsed: true })
    const parent = createMockHabit({ id: 'parent' })
    createHabitListSubHabitActions(context).startAddSubHabit(parent)

    expect(context.toggleExpand).toHaveBeenCalledWith('parent')
    expect(context.setSubHabitParent).toHaveBeenCalledWith(parent)
    expect(context.setShowSubHabitModal).toHaveBeenCalledWith(true)
  })

  it('opens the sub-habit form of an expanded parent with no toggle', () => {
    const context = buildContext()
    createHabitListSubHabitActions(context).startAddSubHabit(createMockHabit({ id: 'parent' }))

    expect(context.toggleExpand).not.toHaveBeenCalled()
    expect(context.setShowSubHabitModal).toHaveBeenCalledWith(true)
  })
})
