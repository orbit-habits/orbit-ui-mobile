import type { MenuItem } from '../contracts/overlay/Menu'

type Handler = (() => unknown) | undefined

export interface HabitRowMenuActions {
  onEdit?: Handler
  onSkip?: Handler
  onReschedule?: Handler
  onAddSubHabit?: Handler
  onMoveParent?: Handler
  onDuplicate?: Handler
  onEnterSelectMode?: Handler
  onDrillInto?: Handler
  onDelete?: Handler
}

export interface HabitRowMenuInput {
  actions: HabitRowMenuActions
  completionReadOnly: boolean
  isGeneral: boolean
  isDone: boolean
  canDrillInto: boolean
}

/** The menu of one habit row: the actions that the row can do now, in a fixed order. */
export function buildHabitRowMenuItems(t: (key: string) => string, { actions, completionReadOnly, isGeneral, isDone, canDrillInto }: Readonly<HabitRowMenuInput>): MenuItem[] {
  const items: MenuItem[] = []
  if (actions.onEdit) items.push({ id: 'edit', label: t('common.edit'), icon: 'pencil' })
  if (actions.onSkip && !completionReadOnly && !isGeneral) items.push({ id: 'skip', label: t('habits.actions.skip'), icon: 'player-skip-forward' })
  if (actions.onReschedule && !isDone && !completionReadOnly) items.push({ id: 'reschedule', label: t('habits.actions.rescheduleAstra'), icon: 'calendar-event' })
  if (actions.onAddSubHabit) items.push({ id: 'add', label: t('habits.actions.addSubHabit'), icon: 'subtask' })
  if (actions.onMoveParent) items.push({ id: 'move', label: t('habits.actions.moveUnder'), icon: 'arrows-move' })
  if (actions.onDuplicate) items.push({ id: 'duplicate', label: t('habits.actions.duplicate'), icon: 'copy' })
  if (actions.onEnterSelectMode) items.push({ id: 'select', label: t('common.select'), icon: 'checkbox' })
  if (canDrillInto) items.push({ id: 'drill', label: t('habits.actions.openSubHabits'), icon: 'list-tree' })
  if (actions.onDelete) items.push({ id: 'delete', label: t('habits.actions.delete'), icon: 'trash', destructive: true })
  return items
}

export function runHabitRowMenuAction(actions: HabitRowMenuActions, id: string): void {
  const handlers: Record<string, Handler> = {
    add: actions.onAddSubHabit,
    move: actions.onMoveParent,
    skip: actions.onSkip,
    reschedule: actions.onReschedule,
    edit: actions.onEdit,
    duplicate: actions.onDuplicate,
    select: actions.onEnterSelectMode,
    drill: actions.onDrillInto,
    delete: actions.onDelete,
  }
  handlers[id]?.()
}
