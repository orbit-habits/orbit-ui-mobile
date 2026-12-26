import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { LayoutChangeEvent, View } from 'react-native'

type RegisterRow = (node: View) => () => void
type Measurable = Partial<Pick<View, 'measure' | 'measureLayout'>>

const DeskRowsContext = createContext<RegisterRow | null>(null)
export const DeskRowsProvider = DeskRowsContext.Provider

/** Gives a pill of the desk to its scroll, so that the scroll ends between two rows of pills. Outside a desk it is null. */
export function useDeskRow() {
  return useContext(DeskRowsContext)
}

/** The top of the first pill that a bottom edge at `room` cuts, in points of the scroll content. Null when it cuts no pill. */
export function firstCutTop(rows: readonly { top: number; height: number }[], room: number) {
  const cut = rows.filter(({ top, height }) => top < room - 0.5 && top + height > room + 0.5).map(({ top }) => top)
  return cut.length > 0 ? Math.min(...cut) : null
}

/**
 * Ends the scroll of the desk above the first row of pills that its room would cut, so that each pill shows whole or not at all, and
 * the rest scroll in (#3122). The room is measured with no end, again whenever `basis` (the keyboard, the window, the caption) or the
 * content changes. The New Architecture measures in a layout effect at once, before the paint. The other parts of the screen shrink
 * with the desk, so the end can leave the scroll less room than itself: it then moves up a row, never down, so it settles. A renderer
 * with no native views, as in the tests, has no measure, and the scroll keeps its whole room.
 */
export function useWholeRows(basis: string) {
  const frame = useRef<View>(null)
  const content = useRef<View>(null)
  const rows = useRef(new Set<View>())
  const [contentHeight, setContentHeight] = useState(0)
  const [end, setEnd] = useState<{ key: string; at: number | null } | null>(null)
  const key = `${basis}:${Math.round(contentHeight)}`
  const fresh = end?.key === key
  const at = fresh ? end.at : null
  const register = useCallback<RegisterRow>((node) => {
    rows.current.add(node)
    return () => { rows.current.delete(node) }
  }, [])
  const cutAt = (room: number) => {
    const holder = content.current
    if (!holder || room <= 0) return null
    const places: { top: number; height: number }[] = []
    for (const node of rows.current) (node as Measurable).measureLayout?.(holder, (_left, top, _width, height) => { places.push({ top, height }) })
    const top = firstCutTop(places, room)
    return top !== null && top > 0 ? top : null
  }
  useLayoutEffect(() => {
    const holder: Measurable | null = frame.current
    if (fresh || !holder) return
    let room = 0
    holder.measure?.((_left, _top, _width, height) => { room = height })
    setEnd({ key, at: cutAt(room) })
  }, [fresh, key])
  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    if (at === null || nativeEvent.layout.height >= at - 0.5) return
    const higher = cutAt(nativeEvent.layout.height)
    if (higher !== null && higher < at) setEnd({ key, at: higher })
  }
  const onContentSizeChange = (_width: number, height: number) => setContentHeight(height)
  return { frame, content, register, end: at, onLayout, onContentSizeChange }
}
