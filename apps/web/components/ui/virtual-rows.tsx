'use client'

import { memo, startTransition, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import { defaultRangeExtractor, measureElement, useVirtualizer, type Range } from '@tanstack/react-virtual'
import { resolveMotionPreset } from '@orbit/shared/theme'
import { useListBulk, useListScope } from '@/components/motion/list-motion'
import { afterPaint } from '@/lib/after-paint'
import { observeResize } from '@/lib/shared-resize-observer'
import type { RowRoom } from '@/lib/text-lines'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { rowsEngine } from './rows-engine'

const WHOLE_LIST_LENGTH = 40
const OVERSCAN = 8
const FIRST_OVERSCAN = 1
const NEAR_END = 12

export interface VirtualRow {
  key: string
  heading?: string
}

export interface VirtualRowsProps<Row extends VirtualRow> {
  rows: readonly Row[]
  estimate: (row: Row, room: RowRoom) => number
  renderRow: (row: Row) => ReactNode
  still?: boolean
  keepKey?: string | null
  startKey?: string | null
  edgeControl?: string
  onNearEnd?: () => void
}

type RenderRow = (row: VirtualRow) => ReactNode

const RowContent = memo(function RowContent({ row, renderRow }: Readonly<{ row: VirtualRow; renderRow: RenderRow }>) {
  return renderRow(row)
})

interface Place extends RowRoom {
  scroller: HTMLElement | null
  margin: number
}

const NO_PLACE: Place = { scroller: null, margin: 0, width: 0, rem: 16 }

function scrollerOf(list: HTMLElement) {
  let outer: HTMLElement | null = null
  for (let parent = list.parentElement; parent; parent = parent.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(parent).overflowY)) continue
    if (parent.scrollHeight > parent.clientHeight + 1) return parent
    outer = parent
  }
  return outer
}

function placeOf(list: HTMLElement): Place {
  const scroller = scrollerOf(list)
  if (!scroller) return NO_PLACE
  const { top, width } = list.getBoundingClientRect()
  return { scroller, margin: Math.round(top - scroller.getBoundingClientRect().top + scroller.scrollTop), width, rem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || NO_PLACE.rem }
}

function useListPlace(listRef: { current: HTMLElement | null }, rows: readonly VirtualRow[], scope: string) {
  const [place, setPlace] = useState(NO_PLACE)
  useLayoutEffect(() => {
    const read = () => {
      const next = listRef.current ? placeOf(listRef.current) : NO_PLACE
      setPlace((now) => (now.scroller === next.scroller && now.margin === next.margin && now.width === next.width && now.rem === next.rem ? now : next))
    }
    const unobserve = listRef.current ? observeResize(listRef.current, read) : null
    window.addEventListener('resize', read)
    return () => {
      unobserve?.()
      window.removeEventListener('resize', read)
    }
  }, [listRef, rows, scope])
  return place
}

/**
 * A list of any length that mounts only the rows near the screen, so that no interaction costs more in a long list.
 * Keep the identity of `rows` and `renderRow` while the content stays the same: a scroll then renders only the rows that enter.
 * `estimate` gives the height of a row before the browser places it, from its words and the width of the list. A height that is wrong moves the rows below it when the real one arrives.
 * The list reads it again only for new `rows` or a new width.
 * `keepKey` stays mounted out of the window, for example while a person drags it, and paints over its neighbors.
 * `startKey` is the row that the list opens at, with the row above it in view.
 * Home and End move the focus between the `edgeControl` of the first and of the last row. The list follows the nearest parent
 * that scrolls, which is not the same on each width: the area of a page, a sheet or the whole shell. The rows of a new `ListScope`, of a bulk action and of a `still` list never move.
 * `onNearEnd` runs when the last rows come near the screen, and again when `rows` or the function itself changes while they stay there.
 * https://tanstack.com/virtual/latest/docs/introduction
 */
export function VirtualRows<Row extends VirtualRow>({ rows, estimate, renderRow, still = false, keepKey = null, startKey = null, edgeControl, onNearEnd }: Readonly<VirtualRowsProps<Row>>) {
  'use no memo'
  const scope = useListScope()
  const bulk = useListBulk()
  const listRef = useRef<HTMLDivElement | null>(null)
  const { scroller, margin, width, rem } = useListPlace(listRef, rows, scope)
  const [focusedKey, setFocusedKey] = useState<string | null>(null)
  const [edgeKey, setEdgeKey] = useState<string | null>(null)
  // WHY: the first picture of a list draws only the rows of the screen, and the rows round it come after that picture, in short steps that a press can stop. https://web.dev/articles/optimize-long-tasks
  const [drawn, setDrawn] = useState<{ scope: string | null; more: number }>({ scope: null, more: 0 })
  const short = rows.length <= WHOLE_LIST_LENGTH
  const steps = short ? Math.ceil(rows.length / OVERSCAN) : 1
  const more = drawn.scope === scope ? Math.min(drawn.more, steps) : 0
  useEffect(() => more < steps ? afterPaint(() => startTransition(() => setDrawn({ scope, more: more + 1 }))) : undefined, [scope, more, steps])
  const places = useMemo(() => new Map(rows.map((row, index) => [row.key, index])), [rows])
  const kept = [focusedKey, keepKey, edgeKey].flatMap((key) => key === null ? [] : places.get(key) ?? [])
  const expected = useRef(new Set<string>())
  const virtualizer = useVirtualizer<HTMLElement, HTMLDivElement>({
    count: rows.length,
    getScrollElement: () => scroller,
    estimateSize: useCallback((index: number) => Math.round(estimate(rows[index]!, { width, rem })), [estimate, rows, width, rem]),
    // WHY: only a new `getItemKey` makes the engine read the expected heights again, and they follow the width of the list. https://tanstack.com/virtual/latest/docs/api/virtualizer
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the width and the text size are not read here, and a new one must give a new function
    getItemKey: useCallback((index: number) => rows[index]!.key, [rows, width, rem]),
    // WHY: the scroller takes its height from its content, so it has none before the first rows: the screen is the largest window. https://developer.mozilla.org/en-US/docs/Web/CSS/flex-shrink
    observeElementRect: (_, report) => {
      const read = () => report({ width: window.innerWidth, height: window.innerHeight })
      read()
      window.addEventListener('resize', read)
      return () => window.removeEventListener('resize', read)
    },
    measureElement: (element, entry, instance) => {
      const key = element.dataset.rowKey!
      if (entry) {
        expected.current.delete(key)
        return measureElement(element, entry, instance)
      }
      const measured = instance.itemSizeCache.get(key)
      if (measured !== undefined) return measured
      expected.current.add(key)
      return instance.options.estimateSize(instance.indexFromElement(element))
    },
    initialRect: { width: 0, height: 800 },
    rangeExtractor: (range: Range) => short && more === steps
      ? Array.from({ length: range.count }, (_, index) => index)
      : [...new Set([...defaultRangeExtractor(range), ...kept])].sort((a, b) => a - b),
    overscan: more > 0 ? OVERSCAN * more : FIRST_OVERSCAN,
    // WHY: the rows round the screen are already drawn, so the new ones can come right after the frame that scrolls and never make it longer. https://tanstack.com/virtual/latest/docs/framework/react/react-virtual
    useFlushSync: false,
    scrollMargin: margin,
    directDomUpdates: true,
  })
  // WHY: the engine keeps the height that a row gives when it is drawn as a measured one, and a row drawn before the list has a width gives a wrong one. https://tanstack.com/virtual/latest/docs/api/virtualizer
  const forgetExpected = useEffectEvent(() => {
    const wrong = [...expected.current].filter((key) => {
      const index = places.get(key)
      return index === undefined || virtualizer.itemSizeCache.get(key) !== virtualizer.options.estimateSize(index)
    })
    expected.current.clear()
    if (wrong.length === 0) return
    wrong.forEach((key) => virtualizer.itemSizeCache.delete(key))
    virtualizer.measure({ keepMeasured: true })
  })
  useLayoutEffect(() => { if (width > 0) forgetExpected() }, [width, rem])
  useRowMotion(listRef, rows, scope, still || bulk)
  const openAtStart = useEffectEvent(() => {
    const start = startKey === null ? undefined : places.get(startKey)
    if (start !== undefined) virtualizer.scrollToIndex(Math.max(0, start - 1), { align: 'start' })
  })
  useLayoutEffect(() => { if (scroller) openAtStart() }, [scroller])
  const nearEnd = scroller !== null && (virtualizer.range?.endIndex ?? -1) >= rows.length - NEAR_END
  useEffect(() => { if (nearEnd) onNearEnd?.() }, [nearEnd, rows, onNearEnd])
  useLayoutEffect(() => {
    if (edgeKey === null || !edgeControl) return
    listRef.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(edgeKey)}"] ${edgeControl}`)?.focus()
    setEdgeKey(null)
  }, [edgeKey, edgeControl])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Home' && event.key !== 'End') return
    if (!edgeControl || !(event.target instanceof HTMLElement) || !event.target.matches(edgeControl)) return
    const edge = event.key === 'Home' ? rows.find((row) => row.heading === undefined) : rows.at(-1)
    if (!edge) return
    event.preventDefault()
    setEdgeKey(edge.key)
  }

  return (
    <div ref={(node) => { listRef.current = node; virtualizer.containerRef(node) }} role="presentation" data-virtual-rows="" className="k-rows" onKeyDown={onKeyDown}
      onFocus={(event: FocusEvent<HTMLDivElement>) => setFocusedKey(event.target.closest<HTMLElement>('[data-row-key]')?.dataset.rowKey ?? null)}
      onBlur={() => setFocusedKey(null)}>
      {virtualizer.getVirtualItems().map((item) => (
        <div key={item.key} ref={virtualizer.measureElement} data-index={item.index} data-row-key={rows[item.index]!.key} className={rows[item.index]!.key === keepKey ? 'k-virtual-row z-[1]' : 'k-virtual-row'}>
          <RowContent row={rows[item.index]!} renderRow={renderRow as RenderRow} />
        </div>
      ))}
    </div>
  )
}

rowsEngine.current = VirtualRows

interface ShownRows {
  rows: readonly VirtualRow[]
  places: Map<string, { element: HTMLElement; transform: string }>
}

function rowElements(list: HTMLElement) {
  return [...list.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.dataset.rowKey !== undefined)
}

function useRowMotion(listRef: { current: HTMLElement | null }, rows: readonly VirtualRow[], scope: string, still: boolean) {
  const reduced = useViewportMatch('(prefers-reduced-motion: reduce)')
  const shown = useRef<ShownRows & { scope: string } | null>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const before = shown.current
    const mounted = rowElements(list)
    if (before && before.rows !== rows && before.scope === scope && !still) moveRows(list, mounted, before, rows, reduced)
    shown.current = { rows, scope, places: new Map(mounted.map((element) => [element.dataset.rowKey!, { element, transform: element.style.transform }])) }
  })
}

function moveRows(list: HTMLElement, mounted: HTMLElement[], before: ShownRows, rows: readonly VirtualRow[], reduced: boolean) {
  const enter = resolveMotionPreset('list-enter', reduced)
  const exit = resolveMotionPreset('list-exit', reduced)
  const enterTiming = { duration: enter.enterDuration, easing: `cubic-bezier(${enter.enterEasing.join(',')})` }
  const known = new Set(before.rows.map((row) => row.key))
  for (const element of mounted) {
    const key = element.dataset.rowKey!
    const place = before.places.get(key)
    if (!known.has(key)) element.firstElementChild?.animate([{ opacity: 0, translate: `0 ${reduced ? 0 : enter.shift}px` }, {}], enterTiming)
    else if (place && !reduced && place.transform !== element.style.transform) element.animate([{ transform: place.transform }, {}], enterTiming)
  }
  const kept = new Set(rows.map((row) => row.key))
  for (const [key, { element }] of before.places) {
    if (kept.has(key) || element.isConnected || exit.exitDuration === 0) continue
    element.setAttribute('inert', '')
    element.setAttribute('aria-hidden', 'true')
    delete element.dataset.rowKey
    list.append(element)
    element.animate([{}, { opacity: 0, translate: `0 ${reduced ? 0 : exit.shift}px` }], { duration: exit.exitDuration, easing: `cubic-bezier(${exit.exitEasing.join(',')})`, fill: 'forwards' })
      .finished.then(() => element.remove(), () => element.remove())
  }
}
