import type { HabitScheduleItem, HabitScheduleChild, MoveHabitParentRequest } from '../types/habit'
import { findHabitInList as findHabitNode, mapKeepingSame, withChildren } from './habit-optimistic'

type HabitTreeNode = HabitScheduleItem | HabitScheduleChild

function cloneChildHabit(node: HabitTreeNode): HabitScheduleChild {
  const children = node.children.map((child) => cloneChildHabit(child))

  return {
    ...node,
    id: node.id,
    createdAtUtc: node.createdAtUtc,
    reminderEnabled: node.reminderEnabled,
    reminderTimes: node.reminderTimes,
    scheduledReminders: node.scheduledReminders,
    relativeReminders: node.relativeReminders,
    slipAlertEnabled: node.slipAlertEnabled,
    title: node.title,
    description: node.description,
    frequencyUnit: node.frequencyUnit,
    frequencyQuantity: node.frequencyQuantity,
    isBadHabit: node.isBadHabit,
    isCompleted: node.isCompleted,
    isGeneral: node.isGeneral,
    isFlexible: node.isFlexible,
    days: node.days,
    dueDate: node.dueDate,
    dueTime: node.dueTime,
    dueEndTime: node.dueEndTime,
    endDate: node.endDate,
    scheduledDates: ('scheduledDates' in node ? node.scheduledDates : []) ?? [],
    isOverdue: ('isOverdue' in node ? node.isOverdue : false) ?? false,
    position: node.position,
    checklistItems: node.checklistItems,
    tags: node.tags,
    children,
    hasSubHabits: children.length > 0 || node.hasSubHabits,
    isLoggedInRange: ('isLoggedInRange' in node ? node.isLoggedInRange : false) ?? false,
    instances: 'instances' in node ? node.instances : [],
    searchMatches: node.searchMatches ?? null,
  }
}

function cloneTopLevelHabit(node: HabitTreeNode): HabitScheduleItem {
  const children = node.children.map((child) => cloneChildHabit(child))

  return {
    ...node,
    id: node.id,
    title: node.title,
    description: node.description,
    frequencyUnit: node.frequencyUnit,
    frequencyQuantity: node.frequencyQuantity,
    isBadHabit: node.isBadHabit,
    isCompleted: node.isCompleted,
    isGeneral: node.isGeneral,
    isFlexible: node.isFlexible,
    days: node.days,
    dueDate: node.dueDate,
    dueTime: node.dueTime,
    dueEndTime: node.dueEndTime,
    endDate: node.endDate,
    position: node.position,
    checklistItems: node.checklistItems,
    createdAtUtc: node.createdAtUtc ?? new Date().toISOString(),
    scheduledDates: ('scheduledDates' in node ? node.scheduledDates : []) ?? [],
    isOverdue: ('isOverdue' in node ? node.isOverdue : false) ?? false,
    reminderEnabled: node.reminderEnabled ?? false,
    reminderTimes: node.reminderTimes ?? [],
    scheduledReminders: node.scheduledReminders ?? [],
    relativeReminders: node.relativeReminders ?? [],
    slipAlertEnabled: node.slipAlertEnabled ?? false,
    tags: node.tags,
    children,
    hasSubHabits: children.length > 0 || node.hasSubHabits,
    flexibleTarget: ('flexibleTarget' in node ? node.flexibleTarget : null) ?? null,
    flexibleCompleted: ('flexibleCompleted' in node ? node.flexibleCompleted : null) ?? null,
    isLoggedInRange: ('isLoggedInRange' in node ? node.isLoggedInRange : false) ?? false,
    linkedGoals: 'linkedGoals' in node ? node.linkedGoals : [],
    instances: 'instances' in node ? node.instances : [],
    searchMatches: node.searchMatches ?? null,
  }
}

function findHabitParentId(
  items: HabitScheduleItem[],
  habitId: string,
  parentId: string | null = null,
): string | null | undefined {
  for (const item of items) {
    if (item.id === habitId) return parentId

    const nested = findHabitParentIdInChildren(item.children, habitId, item.id)
    if (nested !== undefined) return nested
  }

  return undefined
}

function findHabitParentIdInChildren(
  children: HabitScheduleChild[],
  habitId: string,
  parentId: string,
): string | null | undefined {
  for (const child of children) {
    if (child.id === habitId) return parentId

    const nested = findHabitParentIdInChildren(child.children, habitId, child.id)
    if (nested !== undefined) return nested
  }

  return undefined
}

function containsHabitId(node: HabitTreeNode, habitId: string): boolean {
  if (node.id === habitId) return true

  return node.children.some((child) => containsHabitId(child, habitId))
}

function reindexHabits<T extends HabitTreeNode>(items: T[]): T[] {
  return mapKeepingSame(items, (item, index) => {
    const next = withChildren(item, reindexHabits(item.children))
    return next.position === index ? next : { ...next, position: index }
  })
}

function removeHabitNode<T extends HabitTreeNode>(items: T[], habitId: string): T[] {
  const remaining = items.filter((item) => item.id !== habitId)
  return mapKeepingSame(remaining, (item) => withChildren(item, removeHabitNode(item.children, habitId)))
}

function insertHabitIntoParent<T extends HabitTreeNode>(items: T[], parentId: string, habit: HabitScheduleChild): T[] {
  return mapKeepingSame(items, (item) => withChildren(item, item.id === parentId
    ? [...item.children, habit]
    : insertHabitIntoParent(item.children, parentId, habit)))
}

export function optimisticMoveHabitParent(
  items: HabitScheduleItem[],
  habitId: string,
  parentId: MoveHabitParentRequest['parentId'],
  removeIfTargetAbsent = false,
): HabitScheduleItem[] {
  const currentParentId = findHabitParentId(items, habitId)
  if (currentParentId === undefined || currentParentId === parentId) {
    return items
  }

  const sourceNode = findHabitNode(items, habitId)
  if (!sourceNode) return items

  if (parentId !== null) {
    const targetNode = findHabitNode(items, parentId)
    if ((!targetNode && !removeIfTargetAbsent) || containsHabitId(sourceNode, parentId)) {
      return items
    }
  }

  const remaining = removeHabitNode(items, habitId)
  return reindexHabits(parentId === null
    ? [...remaining, cloneTopLevelHabit(sourceNode)]
    : insertHabitIntoParent(remaining, parentId, cloneChildHabit(sourceNode)))
}
