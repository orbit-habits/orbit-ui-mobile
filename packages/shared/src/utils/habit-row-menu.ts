import type { MenuItem } from '../contracts/overlay/Menu'

type Handler = (() => unknown) | undefined

export interface HabitRowMenuActions {
  onDetail?: Handler
  onReorder?: (direction: -1 | 1) => void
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
  today?: boolean
  moves?: { earlier: boolean; later: boolean }
}

/** The menu of one habit row: the actions that the row can do now, in a fixed order. */
export function buildHabitRowMenuItems(t: (key: string) => string, { actions, completionReadOnly, isGeneral, isDone, canDrillInto, today, moves }: Readonly<HabitRowMenuInput>): MenuItem[] {
  const items: MenuItem[] = []
  if (actions.onEdit) items.push({ id: 'edit', label: t('common.edit'), icon: 'pencil' })
  if (actions.onSkip && !completionReadOnly && !isGeneral) items.push({ id: 'skip', label: t('habits.actions.skip'), icon: 'player-skip-forward' })
  if (actions.onReschedule && !isDone && !completionReadOnly) items.push({ id: 'reschedule', label: t('habits.actions.rescheduleAi'), icon: 'calendar-event' })
  if (actions.onAddSubHabit) items.push({ id: 'add', label: t('habits.actions.addSubHabit'), icon: 'subtask' })
  if (actions.onMoveParent) items.push({ id: 'move', label: t('habits.actions.moveUnder'), icon: 'arrows-move' })
  if (actions.onDuplicate) items.push({ id: 'duplicate', label: t('habits.actions.duplicate'), icon: 'copy' })
  if (actions.onEnterSelectMode) items.push({ id: 'select', label: t('common.select'), icon: 'checkbox' })
  if (canDrillInto) items.push({ id: 'drill', label: t('habits.actions.openSubHabits'), icon: 'list-tree' })
  if (today && actions.onDetail) items.push({ id: 'open', label: t('today.dial.openHabit'), icon: 'eye' })
  if (moves && actions.onReorder) {
    items.push({ id: 'move-earlier', label: t('today.dial.moveEarlier'), icon: 'chevrons-up', disabled: !moves.earlier })
    items.push({ id: 'move-later', label: t('today.dial.moveLater'), icon: 'chevrons-down', disabled: !moves.later })
  }
  if (actions.onDelete) items.push({ id: 'delete', label: t('habits.actions.delete'), icon: 'trash', destructive: true })
  return items
}

export function runHabitRowMenuAction(actions: HabitRowMenuActions, id: string): void {
  const handlers: Record<string, Handler> = {
    open: actions.onDetail,
    'move-earlier': () => actions.onReorder?.(-1),
    'move-later': () => actions.onReorder?.(1),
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
