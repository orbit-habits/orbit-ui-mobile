import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { LayoutChangeEvent } from 'react-native'
import { useOrbitScreenFocused } from '@/components/ui/orbit-screen-focus'

type Kept = { offset: number; viewport: number }

/**
 * Puts a list back where the person left it when the screen that covered it closes.
 * The shell drops its bars under a screen that has none, so the covered list grows and Android cuts its offset to the new end.
 * The bars come back on the close, and the list then showed rows higher than the person left it: https://github.com/orbit-habits/orbit-tickets/issues/3111
 * `scrollTo` keeps one identity, as a `useCallback` over refs, so the handlers keep theirs.
 */
export function useKeptListOffset(scrollTo: (offset: number) => void) {
  const focused = useOrbitScreenFocused()
  const focusedRef = useRef(focused)
  const offset = useRef(0)
  const viewport = useRef(0)
  const kept = useRef<Kept | null>(null)

  const restore = useCallback(() => {
    const place = kept.current
    if (!focusedRef.current || place === null || Math.abs(viewport.current - place.viewport) >= 1) return
    kept.current = null
    scrollTo(place.offset)
  }, [scrollTo])

  useEffect(() => {
    focusedRef.current = focused
    if (focused) restore()
    else kept.current = { offset: offset.current, viewport: viewport.current }
  }, [focused, restore])

  return useMemo(() => ({
    onScroll: (y: number) => { offset.current = y },
    onScrollBeginDrag: () => { kept.current = null },
    onLayout: (event: LayoutChangeEvent) => {
      viewport.current = event.nativeEvent.layout.height
      restore()
    },
  }), [restore])
}
