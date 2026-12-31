'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { DialAction, DialHabit, DialMoon, SceneSpec } from '@orbit/shared/contracts/kit'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildHabitRowMenuItems, dialFrontAfterCheck, dialFrontAfterSkip, flattenDialRows, getHabitCheckLabelKeys, keepById, keepDialFront, runHabitRowMenuAction, sceneObjectOf, type buildDialFacts, type DialItem } from '@orbit/shared/utils'
import type { MenuPosition } from '@/components/ui/menu-position'
import { DayDial } from '@/components/kit/day-dial'
import { focusDialFront } from '@/components/kit/dial-motion'
import { getShellHeading } from '@/components/shell/shell-heading'
import { afterPaint } from '@/lib/after-paint'
import { cheerOrbit, sighOrbit } from '@/components/scene'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import * as Menu from '@/components/ui/dropdown-menu'
import { useDialSize } from '@/hooks/use-dial-size'
import { useSetupSteps } from '@/components/today/use-setup-steps'
import { useUIStore } from '@/stores/ui-store'
import type { HabitRowActions } from '../habit-row'
import { CalendarEvent, MoreHorizontal, SkipForward, X } from '@/components/ui/icons'

/** What the dial needs to know about one habit of the day. The list builds it with the same rules as its rows. */
export interface DialRowInfo {
  habit: NormalizedHabit
  depth: number
  hasChildren: boolean
  progress?: { done: number; total: number }
  loggable: boolean
  readOnly: boolean
  state: HabitStatus
  canDrill: boolean
  actions: HabitRowActions
}

interface TodayDialProps {
  hrefOf?: (id: string) => string
  roots: readonly NormalizedHabit[]
  getVisibleChildren: (id: string) => readonly NormalizedHabit[]
  open: ReadonlySet<string>
  onToggleOpen: (id: string) => void
  factsOf: (row: DialRowInfo, done: boolean, partsLabel: string | undefined) => ReturnType<typeof buildDialFacts>
  canMove: (habit: NormalizedHabit, direction: -1 | 1) => boolean
  refusedId: string | null
  doneOf: (habit: NormalizedHabit) => boolean
  rowOf: (habit: NormalizedHabit, depth: number, hasChildren: boolean) => DialRowInfo
  onScene: (scene: SceneSpec | null) => void
  stepsEnabled: boolean
}

interface RosterEntry { id: string; text: string; place: number }

const ROSTER_STEP = 10
const DIAL_MENU = 'today-dial-menu'

function keepFocusOnDial() {
  const active = document.activeElement
  const dial = document.querySelector('[data-scene="dial"]')
  const inMenu = active?.closest(`#${DIAL_MENU}`)
  const shell = dial?.closest('[data-shell]')
  if (!dial || !shell || (!dial.contains(active) && !inMenu)) return
  afterPaint(() => {
    const focused = document.activeElement
    if (!shell.isConnected || (focused !== active && focused !== document.body && !dial.contains(focused))) return
    if (!focusDialFront(dial.isConnected ? dial : null) && focused === document.body) getShellHeading(shell)?.focus({ preventScroll: true })
  })
}

function rosterSpan(count: number, at: number) {
  const step = Math.floor(at / ROSTER_STEP) * ROSTER_STEP
  return { from: Math.max(0, step - ROSTER_STEP), to: Math.min(count, step + 2 * ROSTER_STEP) }
}

const Roster = memo(function Roster({ label, entries, count, onPick, onReach }: Readonly<{ label: string; entries: readonly RosterEntry[]; count: number; onPick: (id: string) => void; onReach: (place: number) => void }>) {
  return (
    <ul className="sr-only" aria-label={label}>
      {entries.map(({ id, text, place }) => <li key={id} aria-setsize={count} aria-posinset={place + 1}><button type="button" tabIndex={-1} onFocus={() => onReach(place)} onClick={() => onPick(id)}>{text}</button></li>)}
    </ul>
  )
})

export function TodayDial({ hrefOf, roots, getVisibleChildren, open, onToggleOpen, doneOf, rowOf, factsOf, canMove, refusedId, onScene, stepsEnabled }: Readonly<TodayDialProps>) {
  const t = useTranslations()
  const setup = useSetupSteps(stepsEnabled)
  const stepIds = new Set((setup?.items ?? []).map((item) => `step:${item.key}`))
  const [radius, setRadius] = useState<number>()
  const size = useDialSize(radius)
  const [skipping, setSkipping] = useState<ReadonlySet<string>>(new Set())
  const rows = useMemo(
    () => flattenDialRows(roots, getVisibleChildren, open).filter(({ habit }) => !skipping.has(habit.id)),
    [roots, getVisibleChildren, open, skipping],
  )
  const [pressed, setPressed] = useState<{ id: string; done: boolean } | null>(null)
  const doneAt = useCallback((habit: NormalizedHabit) => (pressed?.id === habit.id ? pressed.done : doneOf(habit)), [pressed, doneOf])
  const written = useMemo<(DialItem & DialMoon)[]>(
    () => [...rows.map((row) => ({ id: row.habit.id, done: doneOf(row.habit), depth: row.depth })), ...(setup?.items ?? []).map((item) => ({ id: `step:${item.key}`, done: item.done, step: true }))],
    [rows, doneOf, setup?.items],
  )
  const items = useMemo(() => (pressed ? written.map((item) => (item.id === pressed.id ? { ...item, done: pressed.done } : item)) : written), [written, pressed])
  const [front, setFront] = useState<string | null>(null)
  const placeOf = useMemo(() => new Map(items.map((item, place) => [item.id, place])), [items])
  const firstOpen = useMemo(() => keepDialFront(items, null), [items])
  const current = front !== null && placeOf.has(front) ? front : firstOpen
  const index = current === null ? 0 : placeOf.get(current) ?? 0
  const [menu, setMenu] = useState<{ id: string; position?: MenuPosition } | null>(null)
  const byId = useMemo(() => new Map(rows.map((row) => [row.habit.id, row])), [rows])
  const infoOf = useMemo(() => keepById((id: string) => {
    const row = byId.get(id)
    return row ? rowOf(row.habit, row.depth, row.hasChildren) : undefined
  }), [byId, rowOf])

  const objects = useMemo(() => rows.map((row) => sceneObjectOf(row.habit.emoji ?? '') ?? null), [rows])
  const objectsKey = useMemo(() => objects.join(','), [objects])
  useEffect(() => {
    onScene({ act: 'dial', options: size, front: index, objects })
    // WHY: the scene spec follows the place and the objects, not the identity of the list. https://react.dev/learn/removing-effect-dependencies
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the spec follows the place and the objects, not the identity of the list
  }, [index, objectsKey, size, onScene])
  useEffect(() => () => onScene(null), [onScene])

  const stepLabel = (id: string) => setup?.items.find((item) => `step:${item.key}` === id)?.done ? t('habits.statusDot.done') : `${t('habits.logHabit')}: ${t(`today.setupChecklist.items.${id.slice(5)}`)}`
  const checkLabelOf = (row: DialRowInfo) => {
    const done = doneAt(row.habit)
    const keys = getHabitCheckLabelKeys(row.habit.isBadHabit, done ? 'done' : 'empty', done)
    return `${t(keys.actionKey)}: ${row.habit.title}`
  }
  const writeCheck = (row: DialRowInfo, nowDone: boolean) => {
    const write = nowDone ? row.actions.onLog : row.actions.onUnlog
    requestAnimationFrame(() => {
      write?.()
      setTimeout(() => setPressed((p) => (p?.id === row.habit.id ? null : p)), 0)
    })
  }
  const onCheck = (id: string) => {
    if (stepIds.has(id)) {
      if (id === 'step:createHabit') useUIStore.getState().setShowCreateModal(true)
      else if (id === 'step:tryAi') useUIStore.getState().setAiConversationOpen(true)
      else setFront(items.find((item) => !item.done && !stepIds.has(item.id))?.id ?? null)
      return
    }
    const row = infoOf(id)
    if (!row || (!row.loggable && !doneAt(row.habit))) return
    const nowDone = !doneAt(row.habit)
    keepFocusOnDial()
    setPressed({ id, done: nowDone })
    setFront(dialFrontAfterCheck(items, id, nowDone))
    if (nowDone) (row.habit.isBadHabit ? sighOrbit : cheerOrbit)()
    writeCheck(row, nowDone)
  }

  const habitOf = useMemo(() => keepById((id: string): DialHabit | undefined => {
    const step = setup?.items.find((item) => `step:${item.key}` === id)
    if (step) return { id, emoji: '', title: t(`today.setupChecklist.items.${step.key}`), done: step.done, step: true, loggable: !step.done }
    const row = infoOf(id)
    if (!row) return undefined
    const done = doneAt(row.habit)
    const parts = row.progress && row.progress.total > 0 ? { done: row.progress.done, total: row.progress.total, label: t('habits.rowProgress', row.progress) } : undefined
    return {
      id,
      emoji: row.habit.emoji ?? '',
      title: row.habit.title,
      ...factsOf(row, done, parts?.label),
      object: sceneObjectOf(row.habit.emoji ?? '') ?? undefined,
      done,
      parts,
      depth: row.depth,
      slip: row.habit.isBadHabit,
      expanded: row.hasChildren ? open.has(id) : undefined,
      loggable: row.loggable || done,
    }
  }), [infoOf, doneAt, factsOf, open, setup?.items, t])

  const skip = (row: DialRowInfo) => {
    let leaving: readonly string[] = []
    void Promise.resolve(row.actions.onSkip?.((choice) => {
      leaving = choice.leaving
      keepFocusOnDial()
      setFront(dialFrontAfterSkip(items, row.habit.id, choice.ids))
      setSkipping((now) => new Set([...now, ...leaving]))
    })).finally(() => setSkipping((now) => new Set([...now].filter((id) => !leaving.includes(id)))))
  }
  const actionsFor = (id: string) => {
    if (stepIds.has(id)) return setup ? [{ id: 'dismiss', icon: X, label: setup.failed ? t('today.setupChecklist.dismissError') : t('today.setupChecklist.dismiss'), onPress: setup.dismiss }] : []
    const row = infoOf(id)
    if (!row) return []
    const list: DialAction[] = []
    if (row.actions.onSkip && !row.readOnly && !row.habit.isGeneral && !doneAt(row.habit)) {
      list.push({ id: 'skip', icon: SkipForward, label: t('habits.actions.skip'), onPress: () => skip(row) })
    }
    if (row.actions.onReschedule && !doneAt(row.habit)) list.push({ id: 'reschedule', icon: CalendarEvent, label: t('habits.actions.rescheduleAi'), onPress: () => row.actions.onReschedule?.() })
    list.push({ id: 'more', icon: MoreHorizontal, label: t('habits.actions.more'), opensMenu: true })
    return list
  }

  const menuRow = menu && (menu.position || menu.id === current) ? infoOf(menu.id) : undefined
  const menuItems = menuRow ? buildHabitRowMenuItems(t, {
    actions: menuRow.actions, completionReadOnly: menuRow.readOnly, isGeneral: menuRow.habit.isGeneral,
    isDone: menuRow.state === 'done', canDrillInto: menuRow.canDrill, today: true,
    moves: { earlier: canMove(menuRow.habit, -1), later: canMove(menuRow.habit, 1) },
  }) : []
  const onMenuSelect = (id: string) => {
    if (!menuRow) return
    if (id === 'skip') skip(menuRow)
    else runHabitRowMenuAction(menuRow.actions, id)
  }

  const [reached, setReached] = useState<{ place: number; front: string | null } | null>(null)
  const around = rosterSpan(items.length, reached?.front === current ? reached.place : index)
  const roster = items.slice(around.from, around.to).map(({ id, done }, k): RosterEntry => {
    const habit = habitOf(id)
    const slip = byId.get(id)?.habit.isBadHabit === true
    return { id, place: around.from + k, text: [habit?.spoken ?? habit?.title, done && !slip ? t('habits.statusDot.done') : ''].filter(Boolean).join(', ') }
  })

  const live = useRef<HTMLDivElement>(null)
  const frontRow = rows[index]
  const frontName = frontRow?.habit.title ?? (setup?.items[index - rows.length] ? t(`today.setupChecklist.items.${setup.items[index - rows.length]!.key}`) : null)
  useEffect(() => {
    if (live.current && frontName) live.current.textContent = t('today.dial.inFront', { name: frontName })
  }, [frontName, t])

  return (
    <>
      <Menu.Root open={Boolean(menuRow)} position={menu?.position} onOpenChange={(next) => setMenu(next && current ? { id: current } : null)}>
        <DayDial
          hrefOf={hrefOf}
          onMenu={(id, position) => setMenu({ id, position })}
          onRadius={setRadius}
          habits={items}
          habitOf={habitOf}
          front={current}
          label={t('today.dial.label')}
          onFront={setFront}
          onOpen={(id) => { if (stepIds.has(id)) onCheck(id); else infoOf(id)?.actions.onDetail?.() }}
          onToggleParts={onToggleOpen}
          onCheck={onCheck}
          actions={actionsFor}
          checkLabel={(id) => { const row = infoOf(id); return row ? checkLabelOf(row) : stepLabel(id) }}
        />
        {menuRow ? <Menu.Content id={DIAL_MENU} align="start" title={menuRow.habit.title} titleMode="typed" items={menuItems} onSelect={onMenuSelect} /> : null}
      </Menu.Root>
      <div aria-live="polite" aria-atomic="true" className="contents">
        {refusedId !== null && refusedId === current ? <div className="flex-none px-[var(--screen-margin)] pb-3"><OfflineRefusal icon="create" embedded title={t('offline.create.title')} reason={t('offline.create.reason')} /></div> : null}
      </div>
      <div ref={live} role="status" aria-live="polite" className="sr-only" />
      <Roster label={t('habits.sectionLabel')} entries={roster} count={items.length} onPick={setFront} onReach={(place) => setReached({ place, front: current })} />
    </>
  )
}
