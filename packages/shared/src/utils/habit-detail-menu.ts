import type { MenuItem } from '../contracts/overlay/Menu'

export interface HabitDetailMenuInput {
  /** The habit has no sub-habit above it that blocks a skip, and the day can still be changed. */
  canSkip: boolean
  canReschedule: boolean
  /** The device is online, so a sub-habit can be created. */
  canAddSubHabit: boolean
}

type Translate = (key: string) => string

/** The three dots of the page of one habit: the same actions as the menu of a row, in the order of the drawing. */
export function buildHabitDetailMenuItems(t: Translate, input: Readonly<HabitDetailMenuInput>): MenuItem[] {
  const items: MenuItem[] = [{ id: 'edit', label: t('common.edit'), icon: 'pencil' }]
  if (input.canSkip) items.push({ id: 'skip', label: t('habits.actions.skip'), icon: 'player-skip-forward' })
  if (input.canReschedule) items.push({ id: 'reschedule', label: t('habits.actions.rescheduleAstra'), icon: 'astra' })
  if (input.canAddSubHabit) items.push({ id: 'add', label: t('habits.actions.addSubHabit'), icon: 'subtask' })
  items.push({ id: 'review', label: t('habits.detail.askAstra'), icon: 'astra' })
  items.push({ id: 'pause', label: t('shell.composer.chips.habitDetail.pauseThisWeek'), icon: 'snowflake' })
  items.push({ id: 'rename', label: t('shell.composer.chips.habitDetail.rename'), icon: 'pencil' })
  items.push({ id: 'move', label: t('habits.actions.moveUnder'), icon: 'arrows-move' })
  items.push({ id: 'duplicate', label: t('habits.actions.duplicate'), icon: 'copy' })
  items.push({ id: 'delete', label: t('habits.actions.delete'), icon: 'trash', destructive: true })
  return items
}
