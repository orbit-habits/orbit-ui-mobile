import { useCallback, useMemo, useState, type RefObject } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { DialAction, DialHabit, DialMoon, SceneSpec } from '@orbit/shared/contracts/kit'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildDialFacts, buildHabitRowDateModel, canSkipHabitOnDate, dialFrontAfterCheck, dialFrontAfterSkip, flattenDialRows, getHabitCheckLabelKeys, isHabitDoneForRange, isRescheduleReadOnly, keepById, keepDialFront, rescheduleWay, sceneObjectOf } from '@orbit/shared/utils'
import * as Menu from '@/components/ui/dropdown-menu'
import { DayDial } from '@/components/kit/day-dial'
import { SceneSlot } from '@/components/kit/scene-slot'
import { cheerOrbit, sighOrbit } from '@/components/scene'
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
  canReorder: (habit: NormalizedHabit, direction: -1 | 1) => boolean
  selectedDateStr: string
  todayStr: string
  /** False when Reschedule would take today away: see `canMoveTurnFrom`. */
  movesTurn?: boolean
}

const STEP = 'step:'

interface Entry {
  habit: NormalizedHabit
  dial: DialHabit
  canSkip: boolean
  canReschedule: boolean
  hasChildren: boolean
}

function menuItems(entry: Entry, canMove: (direction: -1 | 1) => boolean, t: (key: string) => string): MenuItem[] {
  const { habit, canSkip, canReschedule } = entry
  const items: MenuItem[] = [{ id: 'edit', label: t('common.edit'), icon: 'pencil' }]
  if (canSkip) items.push({ id: 'skip', label: t('habits.actions.skip'), icon: 'player-skip-forward' })
  if (canReschedule) items.push({ id: 'reschedule', label: t('habits.actions.rescheduleAi'), icon: 'calendar-event' })
  items.push({ id: 'add', label: t('habits.actions.addSubHabit'), icon: 'subtask' })
  items.push({ id: 'move', label: t('habits.actions.moveUnder'), icon: 'arrows-move' })
  items.push({ id: 'duplicate', label: t('habits.actions.duplicate'), icon: 'copy' })
  items.push({ id: 'select', label: t('common.select'), icon: 'checkbox' })
  if (entry.hasChildren) items.push({ id: 'drill', label: t('habits.actions.openSubHabits'), icon: 'list-tree' })
  items.push({ id: 'open', label: t('today.dial.openHabit'), icon: 'external-link' })
  items.push({ id: 'earlier', label: t('today.dial.moveEarlier'), icon: 'chevrons-up', disabled: !canMove(-1) })
  items.push({ id: 'later', label: t('today.dial.moveLater'), icon: 'chevrons-down', disabled: !canMove(1) })
  items.push({ id: 'delete', label: t('habits.actions.delete'), icon: 'trash', destructive: true })
  return items.filter((item) => item.id !== 'open' || habit.id)
}

/** The day as a dial: the habits are moons on the orbit, and the habit in front has its check. */
export function TodayDial({ roots, getVisibleChildren, getChildrenProgress, openIds, onToggleOpen, recentlyCompletedIds, handlers, onReorder, canReorder, selectedDateStr, todayStr, movesTurn = true }: Readonly<TodayDialProps>) {
  const { t, i18n } = useTranslation()
  const { displayTime } = useTimeFormat()
  const [chosen, setChosen] = useState<string | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [skipping, setSkipping] = useState<ReadonlySet<string>>(new Set())
  const setup = useSetupSteps(selectedDateStr === todayStr)
  const steps = setup?.items
  const rows = useMemo(() => flattenDialRows(roots, getVisibleChildren, openIds).filter(({ habit }) => !skipping.has(habit.id)), [roots, getVisibleChildren, openIds, skipping])
  const rowOf = useMemo(() => new Map(rows.map((row) => [row.habit.id, row])), [rows])
  const items = useMemo<(DialMoon & { done: boolean })[]>(() => [
    ...rows.map(({ habit, depth }) => ({ id: habit.id, done: isHabitDoneForRange(habit) || recentlyCompletedIds.has(habit.id), depth })),
    ...(steps ?? []).map((item) => ({ id: STEP + item.key, done: item.done, step: true })),
  ], [rows, recentlyCompletedIds, steps])
  const build = useCallback((id: string): Entry | undefined => {
    const row = rowOf.get(id)
    if (!row) return undefined
    const { habit, depth, hasChildren } = row
    const done = isHabitDoneForRange(habit) || recentlyCompletedIds.has(habit.id)
    const model = buildHabitRowDateModel(habit, selectedDateStr, todayStr)
    const progress = hasChildren ? getChildrenProgress(habit.id) : undefined
    const parts = progress && progress.total > 0 ? { ...progress, label: t('habits.rowProgress', progress) } : undefined
    return {
      habit,
      hasChildren,
      dial: {
        id,
        emoji: habit.emoji ?? '',
        title: habit.title,
        ...buildDialFacts(habit, { done, hasChildren, partsLabel: parts?.label, selectedDate: selectedDateStr, today: todayStr, locale: i18n.language, displayTime, t }),
        object: sceneObjectOf(habit.emoji),
        done,
        parts,
        depth,
        slip: habit.isBadHabit,
        expanded: hasChildren ? openIds.has(id) : undefined,
        loggable: model.canLog || done,
      },
      canSkip: !model.completionReadOnly && !habit.isGeneral && canSkipHabitOnDate(habit, selectedDateStr, todayStr),
      canReschedule: rescheduleWay(habit, { readOnly: isRescheduleReadOnly(habit, selectedDateStr, todayStr, model.completionReadOnly), done, movesTurn }) !== null,
    }
  }, [rowOf, getChildrenProgress, openIds, recentlyCompletedIds, selectedDateStr, todayStr, movesTurn, displayTime, t, i18n.language])
  const entryOf = useMemo(() => keepById(build), [build])
  const habitOf = useMemo(() => keepById((id: string): DialHabit | undefined => {
    const step = steps?.find((item) => STEP + item.key === id)
    return step ? { id, emoji: '', title: t(`today.setupChecklist.items.${step.key}`), done: step.done, step: true, loggable: !step.done } : entryOf(id)?.dial
  }), [entryOf, steps, t])

  const placeOf = useMemo(() => new Map(items.map((item, place) => [item.id, place])), [items])
  const firstOpen = useMemo(() => keepDialFront(items, null), [items])
  const front = chosen !== null && placeOf.has(chosen) ? chosen : firstOpen
  const frontIndex = front === null ? 0 : placeOf.get(front) ?? 0
  const objects = useMemo(() => items.map((item) => sceneObjectOf(rowOf.get(item.id)?.habit.emoji) ?? null), [items, rowOf])
  const scene = useMemo<SceneSpec>(() => ({ act: 'dial', front: frontIndex, objects }), [objects, frontIndex])

  const skip = (habit: NormalizedHabit) => {
    let leaving: readonly string[] = []
    void handlers.current.skip(habit, (choice) => {
      leaving = choice.leaving
      setChosen(dialFrontAfterSkip(items, habit.id, choice.ids))
      setSkipping((now) => new Set([...now, ...leaving]))
    }).finally(() => setSkipping((now) => new Set([...now].filter((id) => !leaving.includes(id)))))
  }
  const check = (id: string) => {
    if (id.startsWith(STEP)) {
      if (id === `${STEP}createHabit`) useUIStore.getState().setShowCreateModal(true)
      else if (id === `${STEP}tryAi`) useUIStore.getState().setAiConversationOpen(true)
      else setChosen(items.find((item) => !item.done && !item.id.startsWith(STEP))?.id ?? null)
      return
    }
    const entry = entryOf(id)
    if (!entry) return
    const next = !entry.dial.done
    void handlers.current.toggle(entry.habit, next ? 'log' : 'unlog')
    setChosen(dialFrontAfterCheck(items, id, next))
    if (next) (entry.habit.isBadHabit ? sighOrbit : cheerOrbit)()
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
    if (entry.canReschedule) list.push({ id: 'reschedule', icon: CalendarEvent, label: t('habits.actions.rescheduleAi'), onPress: () => handlers.current.reschedule(entry.habit) })
    list.push({ id: 'more', icon: MoreHorizontal, label: t('habits.actions.more'), onPress: () => setMenuId(id) })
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
      <DayDial
        habits={items}
        habitOf={habitOf}
        front={front}
        onFront={setChosen}
        onOpen={(id) => { const entry = entryOf(id); if (entry) handlers.current.detail(entry.habit); else check(id) }}
        onToggleParts={onToggleOpen}
        onCheck={check}
        actions={actions}
        checkLabel={checkLabel}
        label={t('today.dial.label')}
      />
      <SceneSlot scene={scene} talk />
      <Menu.Root open={menuEntry !== undefined} onOpenChange={(open) => { if (!open) setMenuId(null) }}>
        {menuEntry ? <Menu.Content title={menuEntry.habit.title || t('habits.actions.menuTitle')} titleMode="typed" items={menuItems(menuEntry, (direction) => canReorder(menuEntry.habit, direction), t)} onSelect={(id) => { setMenuId(null); run(menuEntry, id) }} /> : null}
      </Menu.Root>
    </View>
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
