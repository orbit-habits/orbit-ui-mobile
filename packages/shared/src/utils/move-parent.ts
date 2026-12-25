import type { HabitDetail, NormalizedHabit, UpdateHabitRequest } from '../types/habit'
import { buildChildrenIndex, sortNormalizedHabits } from './habit-normalization'
import { filterMoveTargetsBySearch, isHabitSelectableAsMoveTarget } from './habit-visibility'

export interface MoveParentOption {
  id: string | null
  label: string
  emoji: string | null
  depth: number
  childCount: number
  disabled: boolean
  reason: string | null
}

export interface MoveParentRowProps {
  option: MoveParentOption
  selected: boolean
  isCurrentParent: boolean
  currentLabel: string
  onSelect: (optionId: string | null) => void
}

export interface MoveParentPickerProps {
  selectionOnly?: boolean
  /** The title of a selection-only picker, in the words of the surface that opens it. The full form keeps its field noun. */
  selectionTitle?: string
  movingHabitTitle: string | null
  movingHabitCount?: number
  error?: string | null
  movingHabitParentId: string | null | undefined
  options: MoveParentOption[]
  selectedMoveParentId: string | null | undefined
  canSubmit: boolean
  inventoryState?: 'loading' | 'error' | 'stale'
  onRetryInventory?: () => void
  onClose: () => void
  onConfirm: () => void | Promise<boolean>
  onSelectOption: (optionId: string | null) => void
}

interface MoveInventoryQuery {
  data: { habitsById: ReadonlyMap<string, NormalizedHabit> } | undefined
  isSuccess: boolean
  isFetching: boolean
  isError: boolean
}

export interface MoveParentInventory {
  habitsById: Map<string, NormalizedHabit>
  getChildren: (parentId: string) => NormalizedHabit[]
  topLevelHabits: NormalizedHabit[]
  state: 'loading' | 'error' | undefined
}

type InventoryHabits = NonNullable<MoveInventoryQuery['data']>['habitsById']
type InventoryIndex = Omit<MoveParentInventory, 'state'>

const inventories = new WeakMap<InventoryHabits, WeakMap<InventoryHabits, InventoryIndex>>()

function indexInventory(scheduled: InventoryHabits, general: InventoryHabits): InventoryIndex {
  const known = inventories.get(scheduled)?.get(general)
  if (known) return known
  const index = buildInventoryIndex(new Map([...scheduled, ...general]))
  const byGeneral = inventories.get(scheduled) ?? new WeakMap<InventoryHabits, InventoryIndex>()
  inventories.set(scheduled, byGeneral.set(general, index))
  return index
}

function buildInventoryIndex(habitsById: Map<string, NormalizedHabit>): InventoryIndex {
  const childrenByParent = buildChildrenIndex(habitsById)
  const sorted = new Map<string, NormalizedHabit[]>()
  const getChildren = (parentId: string) => {
    const known = sorted.get(parentId)
    if (known) return known
    const children = (childrenByParent.get(parentId) ?? []).map((id) => habitsById.get(id)!).sort(sortNormalizedHabits)
    sorted.set(parentId, children)
    return children
  }
  const topLevelHabits = Array.from(habitsById.values())
    .filter((habit) => habit.parentId === null).sort(sortNormalizedHabits)
  return { habitsById, getChildren, topLevelHabits }
}

/** The habits that a move can use. The same two answers of the server give the same index, so a render never sorts them again. */
export function getMoveParentInventory(scheduled: MoveInventoryQuery, general: MoveInventoryQuery): MoveParentInventory {
  if (scheduled.isError || general.isError) return { ...buildInventoryIndex(new Map()), state: 'error' }
  if (!scheduled.isSuccess || !general.isSuccess || scheduled.isFetching || general.isFetching || !scheduled.data || !general.data) {
    return { ...buildInventoryIndex(new Map()), state: 'loading' }
  }
  return { ...indexInventory(scheduled.data.habitsById, general.data.habitsById), state: undefined }
}

export function getMoveParentRowAvailability(option: MoveParentOption, currentLabel: string):
  { disabled: true; reason: string } | { disabled: false } {
  return option.disabled ? { disabled: true, reason: option.reason ?? currentLabel } : { disabled: false }
}

export function getMoveParentPickerRows(options: MoveParentOption[], searchQuery: string): {
  rootOption: MoveParentOption | null
  showSearch: boolean
  treeRows: MoveParentOption[]
  isSearchEmpty: boolean
} {
  const rootOption = options.find((option) => option.id === null) ?? null
  const showSearch = options.filter((option) => option.id !== null).length > 8
  const rows = showSearch ? filterMoveTargetsBySearch(options, searchQuery) : options
  const treeRows = rows.filter((option) => option.id !== null)
  return { rootOption, showSearch, treeRows, isSearchEmpty: showSearch && searchQuery.trim().length > 0 && treeRows.length === 0 }
}

export function getMoveParentScrollOffset(current: { y: number; height: number } | null, previousHeight?: number): number {
  return current ? Math.max(0, current.y - (previousHeight ?? current.height)) : 0
}

export interface MoveTargetValidation {
  valid: boolean
  reason: string | null
}

interface MoveValidationDeps {
  habitsById: ReadonlyMap<string, NormalizedHabit>
  getChildren: (habitId: string) => NormalizedHabit[]
  maxHabitDepth: number
  t: (key: string, params?: Record<string, number>) => string
}

interface MoveParentOptionsDeps {
  state?: MoveParentInventory['state']
  selectionOnly?: boolean
  habitsById: ReadonlyMap<string, NormalizedHabit>
  maxHabitDepth: number
  includeCompleted?: boolean
  topLevelHabits: NormalizedHabit[]
  getChildren: (habitId: string) => NormalizedHabit[]
  validateMoveTarget: (
    targetParentId: string | null,
    draggedId: string,
  ) => MoveTargetValidation
  t: (key: string, params?: Record<string, number>) => string
}

/** Depth of a habit in the tree (0 = top level), by walking parent links. */
export function getHabitDepth(
  habitsById: ReadonlyMap<string, NormalizedHabit>,
  habitId: string,
): number {
  let depth = 0
  let current = habitsById.get(habitId)
  while (current?.parentId) {
    depth++
    current = habitsById.get(current.parentId)
  }
  return depth
}

/** Deepest depth reachable below (and including) a habit, given a base depth. */
export function getSubtreeMaxDepth(
  getChildren: (habitId: string) => NormalizedHabit[],
  habitId: string,
  baseDepth: number,
): number {
  let max = baseDepth
  const children = getChildren(habitId)
  for (const child of children) {
    const childMax = getSubtreeMaxDepth(getChildren, child.id, baseDepth + 1)
    if (childMax > max) max = childMax
  }
  return max
}

/** Whether candidateId sits anywhere below ancestorId in the tree. */
export function isHabitDescendant(
  habitsById: ReadonlyMap<string, NormalizedHabit>,
  candidateId: string,
  ancestorId: string,
): boolean {
  let current = habitsById.get(candidateId)
  while (current?.parentId) {
    if (current.parentId === ancestorId) return true
    current = habitsById.get(current.parentId)
  }
  return false
}

/** Validates whether draggedId may be re-parented under targetParentId,
 *  rejecting self, descendant targets, and depth-limit violations. */
export function validateMoveTarget(
  deps: MoveValidationDeps,
  targetParentId: string | null,
  draggedId: string,
  isGeneral = deps.habitsById.get(draggedId)?.isGeneral,
): MoveTargetValidation {
  const { habitsById, getChildren, maxHabitDepth, t } = deps

  if (targetParentId === draggedId) {
    return { valid: false, reason: t('habits.moveParent.invalidSelf') }
  }

  if (targetParentId && isHabitDescendant(habitsById, targetParentId, draggedId)) {
    return { valid: false, reason: t('habits.moveParent.invalidDescendant') }
  }

  if (targetParentId && habitsById.get(targetParentId)?.isGeneral !== isGeneral) {
    return { valid: false, reason: t('errors.api.generalMismatchWithParent') }
  }

  const newParentDepth = targetParentId
    ? getHabitDepth(habitsById, targetParentId)
    : -1
  const subtreeMax = getSubtreeMaxDepth(getChildren, draggedId, newParentDepth + 1)
  if (subtreeMax >= maxHabitDepth) {
    return {
      valid: false,
      reason: t('habits.moveParent.invalidDepth', { max: maxHabitDepth }),
    }
  }

  return { valid: true, reason: null }
}

/** Builds the flattened, depth-ordered list of move-parent targets (root plus
 *  every selectable habit in pre-order), each tagged with its validation result,
 *  emoji, and count of selectable children. Completed one-time habits are
 *  omitted unless a descendant is still active. */
export function buildMoveParentOptions(
  deps: MoveParentOptionsDeps,
  movingHabitId: string | readonly string[] | null,
): MoveParentOption[] {
  if (movingHabitId === null) return []
  const { topLevelHabits, getChildren, validateMoveTarget: validate, t } = deps

  const ids = typeof movingHabitId === 'string' ? [movingHabitId] : movingHabitId
  const checkSelection = typeof movingHabitId === 'string' ? null : createMoveSelectionCheck(deps, ids)
  const validateSelection = (target: string | null) => {
    const parents = ids.map((id) => deps.habitsById.get(id)?.parentId)
    if (!deps.selectionOnly && parents.length > 0 && parents.every((parent) => parent !== undefined && parent === target)) {
      return { valid: false, reason: t(ids.length > 1
        ? 'habits.moveParent.invalidCurrentParentMany' : 'habits.moveParent.invalidCurrentParent') }
    }
    return checkSelection ? checkSelection(target) : validate(target, ids[0]!)
  }
  const options: MoveParentOption[] = []
  const rootValidation = validateSelection(null)
  options.push({
    id: null,
    label: t('habits.moveParent.toRoot'),
    emoji: null,
    depth: 0,
    childCount: 0,
    disabled: !rootValidation.valid,
    reason: rootValidation.reason,
  })

  const visit = (habit: NormalizedHabit, depth: number): void => {
    const selectableChildren = getChildren(habit.id).filter((child) =>
      deps.includeCompleted || isHabitSelectableAsMoveTarget(child, getChildren),
    )
    const validation = validateSelection(habit.id)
    options.push({
      id: habit.id,
      label: habit.title,
      emoji: habit.emoji ?? null,
      depth,
      childCount: selectableChildren.length,
      disabled: !validation.valid,
      reason: validation.reason,
    })
    for (const child of selectableChildren) visit(child, depth + 1)
  }

  for (const habit of topLevelHabits) {
    if (deps.includeCompleted || isHabitSelectableAsMoveTarget(habit, getChildren)) visit(habit, 0)
  }

  return options
}

function createMoveSelectionCheck(
  { habitsById, maxHabitDepth, t }: MoveParentOptionsDeps,
  ids: readonly string[],
): (target: string | null) => MoveTargetValidation {
  const invalid = { valid: false, reason: t('habits.moveParent.invalidForSome') }
  const valid = { valid: true, reason: null }
  const moved = new Set(ids)
  const sources = ids.map((id) => habitsById.get(id))
  if (sources.some((habit) => !habit)) return () => invalid
  const parents = new Set(sources.map((habit) => habit!.parentId))
  const kinds = new Set(sources.map((habit) => habit!.isGeneral))
  const chainOf = (start: string | null) => {
    const seen = new Set<string>()
    let id = start
    while (id !== null && !moved.has(id) && !seen.has(id)) {
      seen.add(id)
      id = habitsById.get(id)?.parentId ?? null
    }
    return { length: seen.size, end: id }
  }
  let deepest = 0
  for (const habit of habitsById.values()) {
    const chain = chainOf(habit.id)
    if (chain.end === null) continue
    if (!moved.has(chain.end)) return () => invalid
    deepest = Math.max(deepest, chain.length)
  }
  return (target) => {
    if (parents.has(target)) return invalid
    const targetHabit = target === null ? undefined : habitsById.get(target)
    if (targetHabit && [...kinds].some((kind) => kind !== targetHabit.isGeneral)) return invalid
    const chain = chainOf(target)
    return chain.end !== null || chain.length + deepest >= maxHabitDepth ? invalid : valid
  }
}

export function getSharedMoveParentId(habitsById: ReadonlyMap<string, NormalizedHabit>, ids: readonly string[]): string | null | undefined {
  const parents = ids.map((id) => habitsById.get(id)?.parentId)
  return parents.length > 0 && parents.every((parent) => parent === parents[0]) ? parents[0] : undefined
}

export function getMoveParentSelection(
  deps: MoveParentOptionsDeps,
  movingHabitId: string | readonly string[] | null,
  selectedMoveParentId: string | null | undefined,
  targetChosen = false,
): {
  moveIds: readonly string[]
  sharedMoveParentId: string | null | undefined
  moveParentOptions: MoveParentOption[]
  selectedMoveOption: MoveParentOption | null
  inventoryState: MoveParentPickerProps['inventoryState']
} {
  const moveIds = movingHabitId === null ? [] : typeof movingHabitId === 'string' ? [movingHabitId] : movingHabitId
  const moveParentOptions = buildMoveParentOptions(deps, movingHabitId)
  const selectedMoveOption = moveParentOptions.find((option) => option.id === selectedMoveParentId) ?? null
  const inventoryState = deps.state ?? (moveIds.some((id) => !deps.habitsById.has(id)) ? 'error'
    : targetChosen && (!selectedMoveOption || selectedMoveOption.disabled) ? 'stale' : undefined)
  return {
    moveIds,
    sharedMoveParentId: getSharedMoveParentId(deps.habitsById, moveIds),
    moveParentOptions,
    selectedMoveOption,
    inventoryState,
  }
}

export function buildEditorParentChange(baseline: HabitDetail['parentId'], selected: string | null | undefined): Pick<UpdateHabitRequest, 'parentId' | 'clearParent'> {
  if (selected === undefined || baseline === undefined || selected === baseline) return {}
  return selected === null ? { clearParent: true } : { parentId: selected }
}

export function validateEditorParent(
  deps: MoveValidationDeps,
  parentId: string | null,
  sourceId: string,
  isGeneral: boolean,
): MoveTargetValidation {
  const parent = parentId === null ? null : deps.habitsById.get(parentId)
  if (!deps.habitsById.has(sourceId) || (parentId !== null && !parent)) {
    return { valid: false, reason: deps.t('habits.loadError') }
  }
  if ((parent && parent.isGeneral !== isGeneral) || deps.getChildren(sourceId).some((child) => child.isGeneral !== isGeneral)) {
    return { valid: false, reason: deps.t('errors.api.generalMismatchWithParent') }
  }
  return validateMoveTarget(deps, parentId, sourceId, isGeneral)
}
