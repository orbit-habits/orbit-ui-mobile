import { createContext, useContext, useEffect, useRef, useState, type RefObject } from 'react'
import { Platform, type FlatList, type NativeScrollEvent, type NativeSyntheticEvent, type View } from 'react-native'
import { SPACING } from '@orbit/shared/theme'
import { usePrefersReducedMotion } from '@/lib/motion'

type Row = RefObject<View | null>
type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>

export const PendingActionRows = createContext<Set<Row> | null>(null)

export function usePendingActionRow(waiting: boolean) {
  const rows = useContext(PendingActionRows)
  const row = useRef<View>(null)
  useEffect(() => {
    if (!rows || !waiting) return
    rows.add(row)
    return () => { rows.delete(row) }
  }, [rows, waiting])
  return row
}

export function usePendingActionScroll<T>(list: RefObject<FlatList<T> | null>) {
  const [rows] = useState(() => Platform.OS === 'android' ? new Set<Row>() : null)
  const start = useRef<number | null>(null)
  const reducedMotion = usePrefersReducedMotion()

  function begin(event: ScrollEvent) {
    if (rows?.size) start.current = event.nativeEvent.contentOffset.y
  }

  // WHY: Android also sends a momentum end for a programmatic scroll. https://reactnative.dev/docs/scrollview#onmomentumscrollend
  function settle(event: ScrollEvent) {
    const from = start.current
    start.current = null
    if (from === null || !rows?.size) return
    const offset = event.nativeEvent.contentOffset.y
    if (offset <= from) return
    const viewport = list.current?.getNativeScrollRef()?.getBoundingClientRect()
    if (!viewport) return
    for (const row of rows) {
      const rect = row.current?.getBoundingClientRect()
      if (!rect || rect.top >= viewport.bottom || rect.bottom <= viewport.bottom || rect.height > viewport.height) continue
      const gap = Math.min(SPACING.s8, viewport.height - rect.height)
      list.current?.scrollToOffset({ offset: offset + rect.bottom - viewport.bottom + gap, animated: !reducedMotion })
      break
    }
  }

  return { rows, begin, settle }
}
