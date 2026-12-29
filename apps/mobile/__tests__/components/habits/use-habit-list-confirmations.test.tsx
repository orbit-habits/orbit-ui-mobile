import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { useHabitListConfirmations } from '@/components/habits/use-habit-list-confirmations'
import { useAppToastStore } from '@/stores/app-toast-store'

const TestRenderer = require('react-test-renderer')

const captureException = vi.hoisted(() => vi.fn())

vi.mock('@sentry/react-native', () => ({ captureException }))

function mountConfirmations(overrides: { deleteResult?: Promise<unknown>; duplicateResult?: Promise<unknown>; habits?: ReturnType<typeof createMockHabit>[] } = {}) {
  const habits = overrides.habits ?? []
  const deleteMutate = vi.fn().mockReturnValue(overrides.deleteResult ?? Promise.resolve())
  const duplicateMutate = vi.fn().mockReturnValue(overrides.duplicateResult ?? Promise.resolve())
  const queries = {
    habitsById: new Map(habits.map((habit) => [habit.id, habit])),
    childrenByParent: new Map(),
    deleteMutation: { mutateAsync: deleteMutate },
    duplicateMutation: { mutateAsync: duplicateMutate },
  } as unknown as Parameters<typeof useHabitListConfirmations>[0]
  let confirmations!: ReturnType<typeof useHabitListConfirmations>
  function Harness() {
    confirmations = useHabitListConfirmations(queries)
    return null
  }
  TestRenderer.act(() => { TestRenderer.create(<Harness />) })
  return { get current() { return confirmations }, deleteMutate, duplicateMutate }
}

describe('useHabitListConfirmations', () => {
  it('reports a failed duplicate to Sentry and closes the confirmation', async () => {
    const failure = new Error('duplicate failed')
    const mounted = mountConfirmations({ duplicateResult: Promise.reject(failure) })

    TestRenderer.act(() => mounted.current.promptDuplicate(createMockHabit()))
    await TestRenderer.act(() => mounted.current.confirmDuplicate())

    expect(captureException).toHaveBeenCalledWith(failure)
    expect(mounted.current.habitToDuplicate).toBeNull()
  })

  it('says that the copy failed, and keeps the question of a second habit open while the first copy runs', async () => {
    let fail!: (error: Error) => void
    const mounted = mountConfirmations({ duplicateResult: new Promise((_, reject) => { fail = reject }) })
    const second = createMockHabit({ id: 'second' })
    useAppToastStore.setState(useAppToastStore.getInitialState(), true)

    TestRenderer.act(() => mounted.current.promptDuplicate(createMockHabit({ id: 'first' })))
    let done!: Promise<void>
    TestRenderer.act(() => { done = mounted.current.confirmDuplicate() })
    TestRenderer.act(() => mounted.current.promptDuplicate(second))
    await TestRenderer.act(async () => { fail(new Error('duplicate failed')); await done })

    expect(mounted.current.habitToDuplicate).toBe(second)
    expect(JSON.stringify(useAppToastStore.getState())).toContain('habits.errors.duplicateFailed')
  })

  it('duplicates the chosen habit and closes the confirmation with no report', async () => {
    captureException.mockClear()
    const habit = createMockHabit()
    const mounted = mountConfirmations()

    TestRenderer.act(() => mounted.current.promptDuplicate(habit))
    await TestRenderer.act(() => mounted.current.confirmDuplicate())

    expect(mounted.duplicateMutate).toHaveBeenCalledWith(habit.id)
    expect(captureException).not.toHaveBeenCalled()
    expect(mounted.current.habitToDuplicate).toBeNull()
  })

  it('does nothing when no duplicate or delete is pending', async () => {
    const mounted = mountConfirmations()

    await TestRenderer.act(() => mounted.current.confirmDuplicate())
    await TestRenderer.act(() => mounted.current.confirmDelete())

    expect(mounted.duplicateMutate).not.toHaveBeenCalled()
    expect(mounted.deleteMutate).not.toHaveBeenCalled()
    expect(mounted.current.deleteConfirmation).toEqual({ name: '', descendantCount: 0 })
  })

  it('prompts, deletes and releases the pending flag', async () => {
    const habit = createMockHabit({ title: 'Read' })
    const mounted = mountConfirmations({ habits: [habit] })

    TestRenderer.act(() => mounted.current.promptDelete(habit.id))
    expect(mounted.current.showDeleteConfirm).toBe(true)
    expect(mounted.current.deleteConfirmation.name).toBe('Read')

    await TestRenderer.act(() => mounted.current.confirmDelete())

    expect(mounted.deleteMutate).toHaveBeenCalledWith(habit.id)
    expect(mounted.current.showDeleteConfirm).toBe(false)
    expect(mounted.current.deletePending).toBe(false)
  })

  it('releases the pending flag when the delete fails and sends nothing to Sentry', async () => {
    captureException.mockClear()
    const habit = createMockHabit()
    const mounted = mountConfirmations({ habits: [habit], deleteResult: Promise.reject(new Error('delete failed')) })

    TestRenderer.act(() => mounted.current.promptDelete(habit.id))
    await TestRenderer.act(() => mounted.current.confirmDelete())

    expect(mounted.current.deletePending).toBe(false)
    expect(captureException).not.toHaveBeenCalled()
  })

  it('closes and cancels the delete and duplicate confirmations', () => {
    const habit = createMockHabit()
    const mounted = mountConfirmations({ habits: [habit] })

    TestRenderer.act(() => mounted.current.promptDelete(habit.id))
    TestRenderer.act(() => mounted.current.closeDelete())
    expect(mounted.current.deleteConfirmation).toEqual({ name: '', descendantCount: 0 })

    TestRenderer.act(() => mounted.current.promptDelete(habit.id))
    TestRenderer.act(() => mounted.current.cancelDelete())
    expect(mounted.current.showDeleteConfirm).toBe(false)

    TestRenderer.act(() => mounted.current.promptDuplicate(habit))
    TestRenderer.act(() => mounted.current.cancelDuplicate())
    expect(mounted.current.habitToDuplicate).toBeNull()
  })
})
