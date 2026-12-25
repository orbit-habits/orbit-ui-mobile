import { useCallback, useEffect, useMemo, useState } from 'react'
import { resolveMotionPreset } from '@orbit/shared/theme'

export interface PresentedItem<T> {
  item: T
  phase: 'present' | 'enter' | 'exit'
  deadline: number
  shift: number
  turn: number
}

interface RetainedItem {
  id: string
  parentId?: string | null
}

const NO_COLLAPSED_IDS: ReadonlySet<string> = new Set()

function isHiddenByCollapse<T extends RetainedItem>(item: T, shownById: ReadonlyMap<string, T>, collapsedIds: ReadonlySet<string>) {
  for (let parent = shownById.get(item.parentId ?? ''); parent; parent = shownById.get(parent.parentId ?? '')) {
    if (collapsedIds.has(parent.id)) return true
  }
  return false
}

function offsetsOf(entries: readonly PresentedItem<RetainedItem>[], heights: ReadonlyMap<string, number>) {
  const typical = heights.values().next().value ?? 0
  const offsets = new Map<string, number>()
  let offset = 0
  for (const { item } of entries) {
    offsets.set(item.id, offset)
    offset += heights.get(item.id) ?? typical
  }
  return offsets
}

/**
 * The rows of a list with the ones that leave, for the time of their exit. `measure` only remembers a height: a row that enters the
 * window renders no other row. A change of the data gives each row that moves its `shift`, the way back to its old place, with a new `turn`.
 */
export function useRetainedHabitList<T extends RetainedItem>(items: T[], scope: string, reduced: boolean, collapsedIds = NO_COLLAPSED_IDS) {
  const enter = resolveMotionPreset('list-enter', reduced)
  const exit = resolveMotionPreset('list-exit', reduced)
  const [heights] = useState(() => new Map<string, number>())
  const [snapshot, setSnapshot] = useState(() => ({ scope, collapsedIds, source: items, turn: 0,
    entries: items.map((item): PresentedItem<T> => ({ item, phase: 'present', deadline: 0, shift: 0, turn: 0 })) }))
  let entries = snapshot.entries
  if (!isSameSource(snapshot.source, items) || snapshot.scope !== scope || snapshot.collapsedIds !== collapsedIds) {
    const sameScope = snapshot.scope === scope
    const previous = sameScope ? snapshot.entries : []
    const previousById = new Map(previous.map((entry) => [entry.item.id, entry]))
    const nextIds = new Set(items.map((item) => item.id))
    const now = performance.now()
    const turn = snapshot.turn + 1
    entries = items.map((item): PresentedItem<T> => ({ item, shift: 0, turn: 0,
      phase: previousById.has(item.id) || !sameScope ? 'present' : 'enter',
      deadline: now + enter.enterDuration }))
    const shownById = new Map(previous.map(({ item }) => [item.id, item]))
    previous.forEach((entry, index) => {
      if (nextIds.has(entry.item.id) || isHiddenByCollapse(entry.item, shownById, collapsedIds)) return
      entries.splice(Math.min(index, entries.length), 0, { ...entry, phase: 'exit',
        deadline: entry.phase === 'exit' ? entry.deadline : now + exit.exitDuration })
    })
    entries = withShifts(previous, entries, heights, turn)
    setSnapshot({ scope, collapsedIds, source: items, turn, entries })
  }
  useEffect(() => {
    const deadlines = snapshot.entries.filter((entry) => entry.phase !== 'present').map((entry) => entry.deadline)
    if (!deadlines.length) return
    const timeout = setTimeout(() => {
      const now = performance.now()
      setSnapshot((current) => {
        const left = current.entries.filter((entry) => entry.phase !== 'exit' || entry.deadline > now)
          .map((entry) => entry.phase !== 'present' && entry.deadline <= now ? { ...entry, phase: 'present' as const } : entry)
        const turn = current.turn + 1
        return { ...current, turn, entries: left.length === current.entries.length ? left : withShifts(current.entries, left, heights, turn) }
      })
    }, Math.max(0, Math.min(...deadlines) - performance.now()))
    return () => clearTimeout(timeout)
  }, [heights, snapshot])
  const measure = useCallback((id: string, height: number) => { heights.set(id, height) }, [heights])
  const presentedItems = useMemo(() => entries.map((entry) => entry.item), [entries])
  return { rows: entries, items: presentedItems, measure }
}

function isSameSource<T extends RetainedItem>(source: readonly T[], items: readonly T[]) {
  return source === items || source.length === items.length && source.every((previous, index) => {
    const current = items[index]!
    return previous === current || Object.keys(previous).length === Object.keys(current).length &&
      Object.keys(previous).every((key) => previous[key as keyof T] === current[key as keyof T])
  })
}

function withShifts<T extends RetainedItem>(previous: readonly PresentedItem<T>[], next: PresentedItem<T>[], heights: ReadonlyMap<string, number>, turn: number) {
  if (previous.length === 0) return next
  const from = offsetsOf(previous, heights)
  const to = offsetsOf(next, heights)
  return next.map((entry) => {
    const shift = (from.get(entry.item.id) ?? to.get(entry.item.id)!) - to.get(entry.item.id)!
    return shift === 0 ? entry : { ...entry, shift, turn }
  })
}
