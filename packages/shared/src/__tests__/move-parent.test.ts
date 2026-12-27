import { describe, expect, it } from 'vitest'
import { createMockHabit } from './factories'
import {
  buildMoveParentTestTree as buildTree,
  createMoveParentOptionsBuilder,
  describeMoveParentTreeHelpers,
} from '../test-support/move-parent-suite'
import type { NormalizedHabit } from '../types/habit'
import {
  buildMoveParentOptions,
  getMoveParentPickerRows,
  getMoveParentInventory,
  getMoveParentSelection,
  getMoveParentRowAvailability,
  getMoveParentScrollOffset,
  getSharedMoveParentId,
  validateMoveTarget,
} from '../utils/move-parent'

const buildOptions = createMoveParentOptionsBuilder({ buildMoveParentOptions, validateMoveTarget })

describeMoveParentTreeHelpers({
  buildMoveParentOptions,
  validateMoveTarget,
  includeExtraSharedAssertions: true,
  getSharedMoveParentId,
})

describe('move parent picker positioning and search', () => {
  it('keeps disabled reasons and the enabled row state on both adapters', () => {
    const options = buildOptions([createMockHabit({ id: 'source' }), createMockHabit({ id: 'target' })], 'source')
    const source = options.find((option) => option.id === 'source')
    const target = options.find((option) => option.id === 'target')
    if (!source || !target) throw new Error('Missing move options')
    expect(getMoveParentRowAvailability(source, 'Current')).toEqual({ disabled: true, reason: 'habits.moveParent.invalidSelf' })
    expect(getMoveParentRowAvailability({ ...source, reason: null }, 'Current')).toEqual({ disabled: true, reason: 'Current' })
    expect(getMoveParentRowAvailability(target, 'Current')).toEqual({ disabled: false })
  })

  it('places a deep current parent below one row of context without a negative offset', () => {
    expect(getMoveParentScrollOffset({ y: 480, height: 64 }, 48)).toBe(432)
    expect(getMoveParentScrollOffset({ y: 16, height: 64 }, 48)).toBe(0)
    expect(getMoveParentScrollOffset({ y: 480, height: 64 })).toBe(416)
    expect(getMoveParentScrollOffset(null)).toBe(0)
  })

  it('keeps root outside the filtered rows and searches only above eight destinations', () => {
    const habits = Array.from({ length: 9 }, (_, index) => createMockHabit({ id: String(index), title: `Habit ${index}` }))
    const options = buildOptions(habits, '0')
    const filtered = getMoveParentPickerRows(options, 'Habit 8')
    expect(filtered.showSearch).toBe(true)
    expect(filtered.rootOption?.id).toBeNull()
    expect(filtered.treeRows.map((row) => row.id)).toEqual(['8'])
    expect(filtered.isSearchEmpty).toBe(false)
    expect(getMoveParentPickerRows(options, 'absent').isSearchEmpty).toBe(true)
    const shortList = getMoveParentPickerRows(options.slice(0, 9), 'absent')
    expect(shortList.showSearch).toBe(false)
    expect(shortList.treeRows).toHaveLength(8)
  })
})

describe('move parent selection projection', () => {
  it('derives the single, bulk and closed picker from the same target rules', () => {
    const habits = [createMockHabit({ id: 'parent' }), createMockHabit({ id: 'source', parentId: 'parent' }), createMockHabit({ id: 'other' })]
    const tree = buildTree(habits)
    const t = (key: string) => key
    const deps = { ...tree, maxHabitDepth: 9, t,
      validateMoveTarget: (target: string | null, source: string) => validateMoveTarget({ ...tree, maxHabitDepth: 9, t }, target, source) }
    const single = getMoveParentSelection(deps, 'source', 'other')
    expect(single.moveIds).toEqual(['source'])
    expect(single.sharedMoveParentId).toBe('parent')
    expect(single.selectedMoveOption).toMatchObject({ id: 'other', disabled: false })
    const bulk = getMoveParentSelection(deps, ['source', 'other'], 'parent')
    expect(bulk.sharedMoveParentId).toBeUndefined()
    expect(bulk.selectedMoveOption?.disabled).toBe(true)
    const closed = getMoveParentSelection(deps, null, null)
    expect(closed.moveIds).toEqual([])
    expect(closed.moveParentOptions).toEqual([])
    expect(closed.selectedMoveOption).toBeNull()
  })
})

describe('complete move inventory', () => {
  it('combines both forests with their full parent links and stable position ordering', () => {
    const scheduled = { isSuccess: true, isFetching: false, isError: false, data: buildTree([
      createMockHabit({ id: 'scheduled', position: 2 }), createMockHabit({ id: 'child', parentId: 'scheduled', position: 1 }),
      createMockHabit({ id: 'early-child', parentId: 'scheduled', position: 0 }),
    ]) }
    const general = { isSuccess: true, isFetching: false, isError: false, data: buildTree([createMockHabit({ id: 'general', isGeneral: true, position: 0 })]) }
    const inventory = getMoveParentInventory(scheduled, general)
    expect(inventory.state).toBeUndefined()
    expect(inventory.topLevelHabits.map((habit) => habit.id)).toEqual(['general', 'scheduled'])
    expect(inventory.getChildren('scheduled').map((habit) => habit.id)).toEqual(['early-child', 'child'])
    expect(inventory.habitsById.get('child')?.parentId).toBe('scheduled')
    expect(inventory.getChildren('absent')).toEqual([])
  })

  it.each(['scheduled', 'general'] as const)('refuses incomplete, refetching or failed %s topology', (domain) => {
    const ready = { isSuccess: true, isFetching: false, isError: false, data: buildTree([createMockHabit()]) }
    for (const unsettled of [
      { ...ready, data: undefined, isSuccess: false },
      { ...ready, isFetching: true },
      { ...ready, isError: true },
    ]) {
      const inventory = getMoveParentInventory(domain === 'scheduled' ? unsettled : ready, domain === 'general' ? unsettled : ready)
      expect(inventory.state).toBe(unsettled.isError ? 'error' : 'loading')
      expect(inventory.habitsById.size).toBe(0)
      expect(inventory.topLevelHabits).toEqual([])
    }
  })
})

describe('cost of a move of many habits', () => {
  function readsPerPlace(count: number) {
    const habits = Array.from({ length: count }, (_, index) => createMockHabit({ id: `h-${index}`, title: `Habit ${index}` }))
    const tree = buildTree(habits)
    let reads = 0
    const habitsById = new Map(tree.habitsById)
    const get = habitsById.get.bind(habitsById)
    habitsById.get = (id) => { reads++; return get(id) }
    const options = buildMoveParentOptions({
      ...tree, habitsById, getChildren: () => [], maxHabitDepth: 9, t: (key) => key, validateMoveTarget: () => ({ valid: true, reason: null }),
    }, ['h-0', 'h-1'])
    expect(options).toHaveLength(count + 1)
    return reads / count
  }

  it('checks each place with the same few reads in a short and in a long list', () => {
    expect(readsPerPlace(1000)).toBeLessThan(readsPerPlace(50) + 1)
  })

  it('sorts the same answers of the server one time', () => {
    const query = (habits: NormalizedHabit[]) => ({ data: { habitsById: new Map(habits.map((habit) => [habit.id, habit])) }, isSuccess: true, isFetching: false, isError: false })
    const scheduled = query([createMockHabit({ id: 'a' })])
    const general = query([createMockHabit({ id: 'b', isGeneral: true })])
    expect(getMoveParentInventory({ ...scheduled }, { ...general }).topLevelHabits).toBe(getMoveParentInventory(scheduled, general).topLevelHabits)
  })
})
