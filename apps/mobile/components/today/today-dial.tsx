import { useMemo, useState, type ReactNode, type RefObject } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { DialAction, DialHabit, SceneSpec } from '@orbit/shared/contracts/kit'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildHabitRowDateModel, canSkipHabitOnDate, dialFrontAfterCheck, flattenDialRows, getHabitCheckLabelKeys, isHabitDoneForRange, keepDialFront, sceneObjectOf } from '@orbit/shared/utils'
import * as Menu from '@/components/ui/dropdown-menu'
import { DayDial } from '@/components/kit/day-dial'
import { SceneSlot } from '@/components/kit/scene-slot'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useUIStore } from '@/stores/ui-store'
import { useSetupSteps } from './use-setup-steps'
import type { RowActionHandlers } from '@/components/habit-list'
import { CalendarEvent, MoreHorizontal, SkipForward, X } from '@/components/ui/icons'

export type DayProgress = { done: number; total: number }

export interface TodayDialProps {
  roots: readonly NormalizedHabit[]
  getVisibleChildren: (id: string) => readonly NormalizedHabit[]
  getChildrenProgress: (id: string) => DayProgress
  openIds: ReadonlySet<string>
  onToggleOpen: (id: string) => void
  recentlyCompletedIds: ReadonlySet<string>
  handlers: RefObject<RowActionHandlers>
  onReorder: (habit: NormalizedHabit, direction: -1 | 1) => void
  selectedDateStr: string
  todayStr: string
  /** The row above the dial: the day, its count and the list menu. */
  dayHead?: (progress: DayProgress) => ReactNode
}

const STEP = 'step:'

interface Entry {
  habit: NormalizedHabit
  dial: DialHabit
  canSkip: boolean
  canReschedule: boolean
  hasChildren: boolean
}

function menuItems(entry: Entry, t: (key: string) => string): MenuItem[] {
  const { habit, canSkip, canReschedule } = entry
  const items: MenuItem[] = [{ id: 'edit', label: t('common.edit'), icon: 'pencil' }]
  if (canSkip) items.push({ id: 'skip', label: t('habits.actions.skip'), icon: 'player-skip-forward' })
  if (canReschedule) items.push({ id: 'reschedule', label: t('habits.actions.rescheduleAstra'), icon: 'calendar-event' })
  items.push({ id: 'add', label: t('habits.actions.addSubHabit'), icon: 'subtask' })
  items.push({ id: 'move', label: t('habits.actions.moveUnder'), icon: 'arrows-move' })
  items.push({ id: 'duplicate', label: t('habits.actions.duplicate'), icon: 'copy' })
  items.push({ id: 'select', label: t('common.select'), icon: 'checkbox' })
  if (entry.hasChildren) items.push({ id: 'drill', label: t('habits.actions.openSubHabits'), icon: 'list-tree' })
  items.push({ id: 'open', label: t('today.dial.openHabit'), icon: 'external-link' })
  items.push({ id: 'earlier', label: t('today.dial.moveEarlier'), icon: 'chevrons-up' })
  items.push({ id: 'later', label: t('today.dial.moveLater'), icon: 'chevrons-down' })
  items.push({ id: 'delete', label: t('habits.actions.delete'), icon: 'trash', destructive: true })
  return items.filter((item) => item.id !== 'open' || habit.id)
}

/** The day as a dial: the habits are moons on the orbit, and the habit in front has its check. */
export function TodayDial({ roots, getVisibleChildren, getChildrenProgress, openIds, onToggleOpen, recentlyCompletedIds, handlers, onReorder, selectedDateStr, todayStr, dayHead }: Readonly<TodayDialProps>) {
  const { t } = useTranslation()
  const { displayTime } = useTimeFormat()
  const [chosen, setChosen] = useState<string | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [skipping, setSkipping] = useState<ReadonlySet<string>>(new Set())
  const setup = useSetupSteps(selectedDateStr === todayStr)
  const stepMoons = useMemo<DialHabit[]>(() => (setup?.items ?? []).map((item) => ({ id: STEP + item.key, emoji: '', title: t(`today.setupChecklist.items.${item.key}`), done: item.done, step: true, loggable: !item.done })), [setup?.items, t])

  const entries = useMemo<Entry[]>(() => flattenDialRows(roots, getVisibleChildren, openIds).filter(({ habit }) => !skipping.has(habit.id)).map(({ habit, depth, hasChildren }) => {
    const done = isHabitDoneForRange(habit) || recentlyCompletedIds.has(habit.id)
    const model = buildHabitRowDateModel(habit, selectedDateStr, todayStr)
    const progress = hasChildren ? getChildrenProgress(habit.id) : undefined
    const dial: DialHabit = {
      id: habit.id,
      emoji: habit.emoji ?? '',
      title: habit.title,
      meta: habit.dueTime ? displayTime(habit.dueTime) : undefined,
      object: sceneObjectOf(habit.emoji),
      done,
      late: habit.isOverdue && !done ? t('habits.overdue') : undefined,
      parts: progress && progress.total > 0 ? { ...progress, label: t('habits.rowProgress', progress) } : undefined,
      child: depth > 0,
      expanded: hasChildren ? openIds.has(habit.id) : undefined,
      loggable: model.canLog || done,
    }
    return {
      habit,
      dial,
      hasChildren,
      canSkip: !model.completionReadOnly && !habit.isGeneral && canSkipHabitOnDate(habit, selectedDateStr, todayStr),
      canReschedule: !model.completionReadOnly && !habit.isGeneral && !done,
    }
  }), [roots, getVisibleChildren, getChildrenProgress, openIds, recentlyCompletedIds, selectedDateStr, todayStr, displayTime, t, skipping])

  const items = useMemo(() => [...entries.map(({ dial }) => ({ id: dial.id, done: dial.done, child: dial.child })), ...stepMoons.map((moon) => ({ id: moon.id, done: moon.done }))], [entries, stepMoons])
  const front = keepDialFront(items, chosen)
  const frontIndex = Math.max(0, items.findIndex((item) => item.id === front))
  const entryOf = (id: string) => entries.find((entry) => entry.dial.id === id)
  const scene = useMemo<SceneSpec>(() => ({ act: 'dial', front: frontIndex, objects: [...entries.map((entry) => entry.dial.object ?? null), ...stepMoons.map(() => null)] }), [entries, stepMoons, frontIndex])
  const tops = entries.filter((entry) => !entry.dial.child)
  const progress = { done: tops.filter((entry) => entry.dial.done).length, total: tops.length }

  const skip = (habit: NormalizedHabit) => {
    setSkipping((now) => new Set(now).add(habit.id))
    void handlers.current.skip(habit).finally(() => setSkipping((now) => { const next = new Set(now); next.delete(habit.id); return next }))
  }
  const check = (id: string) => {
    if (id.startsWith(STEP)) {
      if (id === `${STEP}createHabit`) useUIStore.getState().setShowCreateModal(true)
      else if (id === `${STEP}tryAstra`) useUIStore.getState().setAstraConversationOpen(true)
      else setChosen(items.find((item) => !item.done && !item.id.startsWith(STEP))?.id ?? null)
      return
    }
    const entry = entryOf(id)
    if (!entry) return
    const next = !entry.dial.done
    void handlers.current.toggle(entry.habit, next ? 'log' : 'unlog')
    setChosen(dialFrontAfterCheck(items, id, next))
  }
  const run = (entry: Entry, id: string) => {
    const act = handlers.current
    const { habit } = entry
    if (id === 'open') act.detail(habit)
    else if (id === 'add') act.addChild(habit)
    else if (id === 'move') act.move(habit.id)
    else if (id === 'skip') skip(habit)
    else if (id === 'reschedule') act.reschedule(habit)
    else if (id === 'edit') act.edit(habit, false)
    else if (id === 'duplicate') act.duplicate(habit)
    else if (id === 'select') act.enterSelectMode(habit.id)
    else if (id === 'earlier') onReorder(habit, -1)
    else if (id === 'later') onReorder(habit, 1)
    else if (id === 'drill') act.drill(habit.id)
    else if (id === 'delete') act.delete(habit.id)
  }
  const actions = (id: string) => {
    if (id.startsWith(STEP)) return setup ? [{ id: 'dismiss', icon: X, label: setup.failed ? t('today.setupChecklist.dismissError') : t('today.setupChecklist.dismiss'), onPress: setup.dismiss }] : []
    const entry = entryOf(id)
    if (!entry) return []
    const list: DialAction[] = []
    if (entry.canSkip) list.push({ id: 'skip', icon: SkipForward, label: t('habits.actions.skip'), onPress: () => skip(entry.habit) })
    if (entry.canReschedule) list.push({ id: 'reschedule', icon: CalendarEvent, label: t('habits.actions.rescheduleAstra'), onPress: () => handlers.current.reschedule(entry.habit) })
    list.push({ id: 'more', icon: MoreHorizontal, iconOnly: true, label: t('habits.actions.moreShort'), name: t('habits.actions.more'), onPress: () => setMenuId(id) })
    return list
  }
  const checkLabel = (id: string) => {
    const entry = entryOf(id)
    if (setup?.items.some((item) => STEP + item.key === id && item.done)) return t('habits.statusDot.done')
    if (!entry) return id.startsWith(STEP) ? `${t('habits.logHabit')}: ${t(`today.setupChecklist.items.${id.slice(STEP.length)}`)}` : ''
    const keys = getHabitCheckLabelKeys(entry.habit.isBadHabit, entry.dial.done ? 'done' : 'empty', entry.dial.done)
    return `${t(keys.actionKey)}: ${entry.habit.title}`
  }
  const menuEntry = menuId ? entryOf(menuId) : undefined

  return (
    <View style={styles.fill}>
      {dayHead?.(progress)}
      <DayDial
        habits={[...entries.map((entry) => entry.dial), ...stepMoons]}
        front={front}
        onFront={setChosen}
        onOpen={(id) => { const entry = entryOf(id); if (entry) handlers.current.detail(entry.habit) }}
        onToggleParts={onToggleOpen}
        onCheck={check}
        actions={actions}
        checkLabel={checkLabel}
        label={t('today.dial.label')}
      />
      <SceneSlot scene={scene} talk />
      <Menu.Root open={menuEntry !== undefined} onOpenChange={(open) => { if (!open) setMenuId(null) }}>
        {menuEntry ? <Menu.Content title={menuEntry.habit.title || t('habits.actions.menuTitle')} titleMode="typed" items={menuItems(menuEntry, t)} onSelect={(id) => { setMenuId(null); run(menuEntry, id) }} /> : null}
      </Menu.Root>
    </View>
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
