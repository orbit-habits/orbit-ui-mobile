import { describe, expect, it } from 'vitest'
import { createMockHabit } from './factories'
import {
  createUIStoreState,
  type UIStoreState,
} from '../stores/ui-store'

function createStoreHarness() {
  let state = {} as UIStoreState
  const set = (
    partial:
      | Partial<UIStoreState>
      | ((current: UIStoreState) => Partial<UIStoreState>),
  ) => {
    const next = typeof partial === 'function' ? partial(state) : partial
    state = { ...state, ...next }
  }
  const get = () => state
  state = createUIStoreState(set, get)
  return {
    getState: () => state,
    setState: (patch: Partial<UIStoreState>) => {
      state = { ...state, ...patch }
    },
  }
}

describe('ui store toggles and setters', () => {
  it('adds then removes a habit id from the selection set', () => {
    const store = createStoreHarness()

    store.getState().toggleHabitSelection('h-1')
    expect(store.getState().selectedHabitIds.has('h-1')).toBe(true)

    store.getState().toggleHabitSelection('h-1')
    expect(store.getState().selectedHabitIds.has('h-1')).toBe(false)
  })

  it('selects every id and then clears the selection and select mode', () => {
    const store = createStoreHarness()

    store.getState().selectAllHabits(['h-1', 'h-2', 'h-3'])
    expect(store.getState().selectedHabitIds).toEqual(new Set(['h-1', 'h-2', 'h-3']))
    expect(store.getState().manuallySelectedIds).toEqual(new Set(['h-1', 'h-2', 'h-3']))

    store.setState({ isSelectMode: true })
    store.getState().clearSelection()
    expect(store.getState().isSelectMode).toBe(false)
    expect(store.getState().selectedHabitIds.size).toBe(0)
    expect(store.getState().manuallySelectedIds.size).toBe(0)
  })

  it('updates the habit modal flag without carrying standalone goal creation', () => {
    const store = createStoreHarness()
    expect(store.getState()).not.toHaveProperty('showCreateGoalModal')
    const { setShowCreateModal } = store.getState()

    setShowCreateModal(true)

    expect(store.getState()).toMatchObject({
      showCreateModal: true,
    })
  })

  it('hands a create request to the registered opener without raising the flag, until it unregisters', () => {
    const store = createStoreHarness()
    let opened = 0
    store.getState().setShowCreateModal(true)
    const unregister = store.getState().registerHabitCreateOpener(() => { opened += 1 })
    expect(opened).toBe(1)
    expect(store.getState().showCreateModal).toBe(false)

    store.getState().setShowCreateModal(true)
    expect(opened).toBe(2)
    expect(store.getState().showCreateModal).toBe(false)

    unregister()
    store.getState().setShowCreateModal(true)
    expect(opened).toBe(2)
    expect(store.getState().showCreateModal).toBe(true)
  })

  it('enqueues then clears the all-done celebration', () => {
    const store = createStoreHarness()

    store.getState().setAllDoneCelebration(true)
    expect(store.getState().activeCelebration?.kind).toBe('all-done')

    store.getState().setAllDoneCelebration(false)
    expect(store.getState().activeCelebration).toBeNull()
    expect(store.getState().allDoneCelebration).toBe(false)
  })

  it('skips the all-done celebration when the checked date is not today', () => {
    const store = createStoreHarness()
    const habit = createMockHabit({ id: 'h-1', isCompleted: true, scheduledDates: ['2000-01-01'] })
    store.getState().checkAllDoneCelebration(
      new Map([['h-1', habit]]), new Map(), '2000-01-01',
    )

    expect(store.getState().allDoneCelebration).toBe(false)
  })

  it('starts a new bulk motion generation for each bulk action and ends it without a new one', () => {
    const store = createStoreHarness()
    expect(store.getState()).toMatchObject({ bulkMotionGeneration: 0, bulkMotionActive: false })
    store.getState().beginBulkMotion()
    expect(store.getState()).toMatchObject({ bulkMotionGeneration: 1, bulkMotionActive: true })
    store.getState().endBulkMotion()
    expect(store.getState()).toMatchObject({ bulkMotionGeneration: 1, bulkMotionActive: false })
    store.getState().beginBulkMotion()
    expect(store.getState().bulkMotionGeneration).toBe(2)
  })

  it('keeps the same filter and selection objects when Today resets with nothing to reset', () => {
    const store = createStoreHarness()
    const { activeFilters, selectedHabitIds, manuallySelectedIds, todayResetVersion } = store.getState()

    store.getState().resetToday()

    expect(store.getState().todayResetVersion).toBe(todayResetVersion + 1)
    expect(store.getState().activeFilters).toBe(activeFilters)
    expect(store.getState().selectedHabitIds).toBe(selectedHabitIds)
    expect(store.getState().manuallySelectedIds).toBe(manuallySelectedIds)
  })

  it('clears the filter and selection when Today resets with something to reset', () => {
    const store = createStoreHarness()
    store.getState().setFilters({ search: 'run' })
    store.getState().toggleHabitSelection('h-1')

    store.getState().resetToday()

    expect(store.getState().activeFilters).toEqual({})
    expect(store.getState().selectedHabitIds.size).toBe(0)
  })
})
