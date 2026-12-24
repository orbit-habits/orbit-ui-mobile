'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { DialAction, DialHabit, SceneSpec } from '@orbit/shared/contracts/kit'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { dialFrontAfterCheck, flattenDialRows, getHabitCheckLabelKeys, keepDialFront, nextInDial, sceneObjectOf, type DialItem } from '@orbit/shared/utils'
import { DayDial } from '@/components/kit/day-dial'
import { cheerOrbit } from '@/components/scene'
import * as Menu from '@/components/ui/dropdown-menu'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { useSetupSteps } from '@/components/today/use-setup-steps'
import { useUIStore } from '@/stores/ui-store'
import type { HabitRowActions } from '../habit-row'
import { buildMenuItems, runMenuAction } from '../habit-row'
import { CalendarEvent, MoreHorizontal, SkipForward, X } from '@/components/ui/icons'

/** What the dial needs to know about one habit of the day. The list builds it with the same rules as its rows. */
export interface DialRowInfo {
  habit: NormalizedHabit
  depth: number
  hasChildren: boolean
  done: boolean
  late: boolean
  words: string[]
  progress?: { done: number; total: number }
  loggable: boolean
  readOnly: boolean
  state: Parameters<typeof buildMenuItems>[5]
  canDrill: boolean
  actions: HabitRowActions
}

interface TodayDialProps {
  roots: readonly NormalizedHabit[]
  getVisibleChildren: (id: string) => readonly NormalizedHabit[]
  open: ReadonlySet<string>
  onToggleOpen: (id: string) => void
  rowOf: (habit: NormalizedHabit, depth: number, hasChildren: boolean) => DialRowInfo
  onScene: (scene: SceneSpec | null) => void
  stepsEnabled: boolean
}

const EXTRA_MENU = { earlier: 'dial-earlier', later: 'dial-later', open: 'dial-open' } as const

function beforeDelete(items: MenuItem[], extra: MenuItem[]): MenuItem[] {
  const at = items.findIndex((item) => item.id === 'delete')
  return at < 0 ? [...items, ...extra] : [...items.slice(0, at), ...extra, ...items.slice(at)]
}

export function TodayDial({ roots, getVisibleChildren, open, onToggleOpen, rowOf, onScene, stepsEnabled }: Readonly<TodayDialProps>) {
  const t = useTranslations()
  const setup = useSetupSteps(stepsEnabled)
  const stepIds = new Set((setup?.items ?? []).map((item) => `step:${item.key}`))
  const wide = useViewportMatch('(min-width: 1024px)')
  const [skipping, setSkipping] = useState<ReadonlySet<string>>(new Set())
  const rows = useMemo(
    () => flattenDialRows(roots, getVisibleChildren, open).filter(({ habit }) => !skipping.has(habit.id)).map((row) => rowOf(row.habit, row.depth, row.hasChildren)),
    [roots, getVisibleChildren, open, rowOf, skipping],
  )
  const [pressed, setPressed] = useState<{ id: string; done: boolean } | null>(null)
  const shownDone = (row: DialRowInfo) => (pressed?.id === row.habit.id ? pressed.done : row.done)
  const items: DialItem[] = [...rows.map((row) => ({ id: row.habit.id, done: shownDone(row), child: row.depth > 0 })), ...(setup?.items ?? []).map((item) => ({ id: `step:${item.key}`, done: item.done }))]
  const [front, setFront] = useState<string | null>(null)
  const current = keepDialFront(items, front)
  const index = Math.max(0, items.findIndex((item) => item.id === current))
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const byId = new Map(rows.map((row) => [row.habit.id, row]))

  const objects = rows.map((row) => sceneObjectOf(row.habit.emoji ?? '') ?? null)
  const objectsKey = objects.join(',')
  useEffect(() => {
    onScene({ act: 'dial', options: wide ? { size: 2.7, thing: 1.7 } : undefined, front: index, objects })
    // WHY: the scene spec follows the place and the objects, not the identity of the list. https://react.dev/learn/removing-effect-dependencies
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the spec follows the place and the objects, not the identity of the list
  }, [index, objectsKey, wide, onScene])
  useEffect(() => () => onScene(null), [onScene])

  const stepLabel = (id: string) => setup?.items.find((item) => `step:${item.key}` === id)?.done ? t('habits.statusDot.done') : `${t('habits.logHabit')}: ${t(`today.setupChecklist.items.${id.slice(5)}`)}`
  const checkLabelOf = (row: DialRowInfo) => {
    const done = shownDone(row)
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
      else if (id === 'step:tryAstra') useUIStore.getState().setAstraConversationOpen(true)
      else setFront(items.find((item) => !item.done && !stepIds.has(item.id))?.id ?? null)
      return
    }
    const row = byId.get(id)
    if (!row || (!row.loggable && !shownDone(row))) return
    const nowDone = !shownDone(row)
    setPressed({ id, done: nowDone })
    setFront(dialFrontAfterCheck(items, id, nowDone))
    if (nowDone) cheerOrbit()
    writeCheck(row, nowDone)
  }

  const stepMoons: DialHabit[] = (setup?.items ?? []).map((item) => ({ id: `step:${item.key}`, emoji: '', title: t(`today.setupChecklist.items.${item.key}`), done: item.done, step: true, loggable: !item.done }))
  const habits: DialHabit[] = [...rows.map((row) => {
    const words = row.words.join(' · ')
    return {
      id: row.habit.id,
      emoji: row.habit.emoji ?? '',
      title: row.habit.title,
      meta: words || undefined,
      object: sceneObjectOf(row.habit.emoji ?? '') ?? undefined,
      done: shownDone(row),
      late: row.late ? t('habits.overdue') : undefined,
      parts: row.progress && row.progress.total > 0 ? { done: row.progress.done, total: row.progress.total, label: t('habits.rowProgress', row.progress) } : undefined,
      child: row.depth > 0,
      expanded: row.hasChildren ? open.has(row.habit.id) : undefined,
      loggable: row.loggable || shownDone(row),
    }
  }), ...stepMoons]

  const actionsFor = (id: string) => {
    if (stepIds.has(id)) return setup ? [{ id: 'dismiss', icon: X, label: setup.failed ? t('today.setupChecklist.dismissError') : t('today.setupChecklist.dismiss'), onPress: setup.dismiss }] : []
    const row = byId.get(id)
    if (!row) return []
    const list: DialAction[] = []
    if (row.actions.onSkip && !row.readOnly && !row.habit.isGeneral && !shownDone(row)) {
      list.push({ id: 'skip', icon: SkipForward, label: t('habits.actions.skip'), onPress: () => {
        const place = items.findIndex((item) => item.id === id)
        setFront(nextInDial(items.map((item) => (item.id === id ? { ...item, done: true } : item)), place) ?? id)
        setSkipping((now) => new Set(now).add(id))
        void Promise.resolve(row.actions.onSkip?.()).finally(() => setSkipping((now) => { const next = new Set(now); next.delete(id); return next }))
      } })
    }
    if (row.actions.onReschedule && !shownDone(row)) list.push({ id: 'reschedule', icon: CalendarEvent, label: t('habits.actions.rescheduleAstra'), onPress: () => row.actions.onReschedule?.() })
    list.push({ id: 'more', icon: MoreHorizontal, iconOnly: true, label: t('habits.actions.moreShort'), name: t('habits.actions.more'), onPress: () => setMenuFor(id) })
    return list
  }

  const menuRow = menuFor ? byId.get(menuFor) : undefined
  const menuItems: MenuItem[] = menuRow
    ? beforeDelete(buildMenuItems(t, menuRow.actions, menuRow.canDrill, menuRow.readOnly, menuRow.habit.isGeneral, menuRow.state), [
        ...(menuRow.actions.onDetail ? [{ id: EXTRA_MENU.open, label: t('today.dial.openHabit'), icon: 'eye' } as MenuItem] : []),
        ...(menuRow.actions.onReorder ? [{ id: EXTRA_MENU.earlier, label: t('today.dial.moveEarlier'), icon: 'chevrons-up' } as MenuItem, { id: EXTRA_MENU.later, label: t('today.dial.moveLater'), icon: 'chevrons-down' } as MenuItem] : []),
      ])
    : []
  const onMenuSelect = (id: string) => {
    if (!menuRow) return
    if (id === EXTRA_MENU.open) menuRow.actions.onDetail?.()
    else if (id === EXTRA_MENU.earlier) menuRow.actions.onReorder?.(-1)
    else if (id === EXTRA_MENU.later) menuRow.actions.onReorder?.(1)
    else runMenuAction(menuRow.actions, id)
  }

  const live = useRef<HTMLDivElement>(null)
  const frontRow = rows[index]
  const frontName = frontRow?.habit.title ?? (setup?.items[index - rows.length] ? t(`today.setupChecklist.items.${setup.items[index - rows.length]!.key}`) : null)
  useEffect(() => {
    if (live.current && frontName) live.current.textContent = t('today.dial.inFront', { name: frontName })
  }, [frontName, t])

  return (
    <>
      <DayDial
        habits={habits}
        front={current}
        label={t('today.dial.label')}
        onFront={setFront}
        onOpen={(id) => byId.get(id)?.actions.onDetail?.()}
        onToggleParts={onToggleOpen}
        onCheck={onCheck}
        actions={actionsFor}
        checkLabel={(id) => { const row = byId.get(id); return row ? checkLabelOf(row) : stepLabel(id) }}
      />
      <div ref={live} role="status" aria-live="polite" className="sr-only" />
      <ul className="sr-only" aria-label={t('habits.sectionLabel')}>
        {(setup?.items ?? []).map((item) => <li key={item.key}><button type="button" onClick={() => setFront(`step:${item.key}`)}>{[t(`today.setupChecklist.items.${item.key}`), item.done ? t('habits.statusDot.done') : ''].filter(Boolean).join(', ')}</button></li>)}
        {rows.map((row) => (
          <li key={row.habit.id}><button type="button" onClick={() => setFront(row.habit.id)}>{[row.habit.title, ...row.words, shownDone(row) ? t('habits.statusDot.done') : ''].filter(Boolean).join(', ')}</button></li>
        ))}
      </ul>
      <Menu.Root open={menuFor !== null} onOpenChange={(next) => { if (!next) setMenuFor(null) }}>
        <Menu.Trigger asChild><button type="button" tabIndex={-1} aria-hidden="true" className="pointer-events-none fixed left-1/2 top-1/3 size-px opacity-0" /></Menu.Trigger>
        {menuRow ? <Menu.Content id="today-dial-menu" title={menuRow.habit.title} titleMode="typed" items={menuItems} onSelect={onMenuSelect} /> : null}
      </Menu.Root>
    </>
  )
}
