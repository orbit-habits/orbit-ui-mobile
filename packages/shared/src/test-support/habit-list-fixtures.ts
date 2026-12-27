import { expect, it } from 'vitest'
import { createMockHabit } from '../__tests__/factories'
import type { NormalizedHabit } from '../types/habit'

export function createSelectedDayCompletionHabits(date = '2026-09-15', earlierDate = '2026-08-01') {
  const dueToday = createMockHabit({
    id: 'due-today',
    dueDate: date,
    scheduledDates: [date],
    instances: [{ date, status: 'Pending', logId: null }],
  })
  const completedToday = createMockHabit({
    id: 'completed-today',
    frequencyUnit: null,
    isCompleted: true,
    isLoggedInRange: true,
    dueDate: date,
    scheduledDates: [],
    instances: [],
  })
  const completedEarlier = createMockHabit({
    id: 'completed-earlier',
    frequencyUnit: null,
    isCompleted: true,
    isLoggedInRange: false,
    dueDate: earlierDate,
    scheduledDates: [],
    instances: [],
  })
  return { dueToday, completedToday, completedEarlier, all: [dueToday, completedToday, completedEarlier] }
}

export function createConcurrentMixedParentHabits(date: string) {
  const parentA = createMockHabit({
    id: 'parent-a',
    title: 'Parent A',
    hasSubHabits: true,
    scheduledDates: [date],
  })
  const parentB = createMockHabit({
    id: 'parent-b',
    title: 'Parent B',
    hasSubHabits: true,
    scheduledDates: [date],
  })
  const children = [
    createMockHabit({ id: 'logged-a', parentId: parentA.id, isCompleted: true, scheduledDates: [date] }),
    createMockHabit({ id: 'skipped-a', parentId: parentA.id, scheduledDates: [date] }),
    createMockHabit({ id: 'logged-b', parentId: parentB.id, isCompleted: true, scheduledDates: [date] }),
    createMockHabit({ id: 'skipped-b', parentId: parentB.id, scheduledDates: [date] }),
  ]
  return { parentA, parentB, children, all: [parentA, parentB, ...children] }
}

export function createThreeLevelHistoricalHabits(date: string) {
  const grandparent = createMockHabit({
    id: 'grandparent',
    title: 'Grandparent',
    hasSubHabits: true,
    scheduledDates: [date],
    instances: [{ date, status: 'Pending', logId: null }],
  })
  const parent = createMockHabit({
    id: 'parent',
    title: 'Parent',
    parentId: 'grandparent',
    hasSubHabits: true,
    scheduledDates: [date],
    instances: [{ date, status: 'Pending', logId: null }],
  })
  const child = createMockHabit({
    id: 'child',
    title: 'Child',
    parentId: 'parent',
    scheduledDates: [date],
  })
  return { grandparent, parent, child, all: [grandparent, parent, child] }
}

export function createTwoBranchHistoricalHabits(date: string) {
  const grandparent = createMockHabit({
    id: 'grandparent',
    hasSubHabits: true,
    scheduledDates: [date],
    instances: [{ date, status: 'Pending', logId: null }],
  })
  const parentA = createMockHabit({
    id: 'parent-a',
    parentId: grandparent.id,
    hasSubHabits: true,
    scheduledDates: [date],
    instances: [{ date, status: 'Pending', logId: null }],
  })
  const parentB = createMockHabit({
    id: 'parent-b',
    parentId: grandparent.id,
    hasSubHabits: true,
    scheduledDates: [date],
    instances: [{ date, status: 'Pending', logId: null }],
  })
  const leafA = createMockHabit({
    id: 'leaf-a',
    parentId: parentA.id,
    scheduledDates: [date],
  })
  const leafB = createMockHabit({
    id: 'leaf-b',
    parentId: parentB.id,
    scheduledDates: [date],
  })
  return { grandparent, parentA, parentB, leafA, leafB, all: [grandparent, parentA, parentB, leafA, leafB] }
}

export interface BulkSettlementHandle {
  settleBulkHabitResolutions: (entries: { habitId: string; mode: 'log' | 'skip' }[], date: string) => void
}

export function registerTwoBranchBulkHierarchyNoopSuite(options: {
  date: string
  act: (callback: () => Promise<void>) => Promise<unknown>
  mountHierarchy: (
    habits: ReturnType<typeof createTwoBranchHistoricalHabits>,
    logImplementation?: (input: { habitId: string }) => Promise<void>,
  ) => { current: BulkSettlementHandle | null }
  getLogInputs: () => { habitId: string }[]
}) {
  const expectNoHierarchyMutations = (habits: { parentA: NormalizedHabit; parentB: NormalizedHabit; grandparent: NormalizedHabit }) => {
    const hierarchyMutations = options.getLogInputs()
      .filter(({ habitId }) => [habits.parentA.id, habits.parentB.id, habits.grandparent.id].includes(habitId))
    expect(hierarchyMutations).toEqual([])
  }

  it('writes no parent and no grandparent after converging bulk branches', async () => {
    const habits = createTwoBranchHistoricalHabits(options.date)
    const ref = options.mountHierarchy(habits)

    await options.act(async () => {
      ref.current?.settleBulkHabitResolutions([
        { habitId: habits.leafA.id, mode: 'log' },
        { habitId: habits.leafB.id, mode: 'log' },
      ], options.date)
      await Promise.resolve()
      await Promise.resolve()
    })

    expectNoHierarchyMutations(habits)
  })

  it('writes nothing on the hierarchy after a bulk log of two branches', async () => {
    const habits = createTwoBranchHistoricalHabits(options.date)
    let rejectParentBMutation: ((reason?: unknown) => void) | undefined
    const pendingParentBMutation = new Promise<void>((_resolve, reject) => {
      rejectParentBMutation = reject
    })
    const ref = options.mountHierarchy(habits, ({ habitId }) =>
      habitId === habits.parentB.id ? pendingParentBMutation : Promise.resolve())

    await options.act(async () => {
      ref.current?.settleBulkHabitResolutions([
        { habitId: habits.leafA.id, mode: 'log' },
        { habitId: habits.leafB.id, mode: 'log' },
      ], options.date)
      await Promise.resolve()
      rejectParentBMutation?.(new Error('rejected'))
      await Promise.allSettled([pendingParentBMutation])
      await Promise.resolve()
    })

    expectNoHierarchyMutations(habits)
  })

  it('writes nothing on the hierarchy after two overlapping bulk calls', async () => {
    const habits = createTwoBranchHistoricalHabits(options.date)
    let resolveParentA: (() => void) | undefined
    let resolveParentB: (() => void) | undefined
    const pendingParentA = new Promise<void>((resolve) => {
      resolveParentA = resolve
    })
    const pendingParentB = new Promise<void>((resolve) => {
      resolveParentB = resolve
    })
    const ref = options.mountHierarchy(habits, ({ habitId }) => {
      if (habitId === habits.parentA.id) return pendingParentA
      if (habitId === habits.parentB.id) return pendingParentB
      return Promise.resolve()
    })

    await options.act(async () => {
      ref.current?.settleBulkHabitResolutions([{ habitId: habits.leafA.id, mode: 'log' }], options.date)
      ref.current?.settleBulkHabitResolutions([{ habitId: habits.leafB.id, mode: 'log' }], options.date)
      await Promise.resolve()
      resolveParentA?.()
      await pendingParentA
      await Promise.resolve()
      resolveParentB?.()
      await pendingParentB
      await Promise.resolve()
    })

    expectNoHierarchyMutations(habits)
  })
}
