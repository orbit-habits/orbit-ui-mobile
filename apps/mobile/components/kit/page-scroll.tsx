import { createContext, useCallback, useContext, useMemo, useRef, useState, type Context, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useSceneMoved } from './scene-slot'
import { useKeptListOffset } from '@/hooks/use-kept-list-offset'

type ShowPart = (node: View, top: number, bottom: number) => void

const PageScrollContext = createContext<ShowPart | null>(null)
const holdsListContext = (scroller: unknown): scroller is { Context: Context<unknown> } => (typeof scroller === 'function' || (typeof scroller === 'object' && scroller !== null)) && 'Context' in scroller
const ListScroller = holdsListContext(ScrollView) ? ScrollView.Context : null

/** Brings the band from `top` to `bottom` of a part, in points from the top of the part, into the view of a page that grows past a low window. Null on a page that does not scroll. */
export function usePageScroll() {
  return useContext(PageScrollContext)
}

/**
 * A page that fills the screen, and scrolls only when its parts need more room than a low window has: a phone on its side, or large letters.
 * The parts that fill take the room that is left, as before, and a part with a least height makes the page longer. https://www.w3.org/WAI/WCAG22/Understanding/reflow.html
 */
export function GrowScroll({ children }: Readonly<{ children: ReactNode }>) {
  const scroller = useRef<ScrollView>(null)
  const frame = useRef<View>(null)
  const restore = useCallback((y: number) => { requestAnimationFrame(() => scroller.current?.scrollTo({ y, animated: false })) }, [])
  const kept = useKeptListOffset(restore)
  const offset = useRef(0)
  const [room, setRoom] = useState({ view: 0, content: 0 })
  const moved = useSceneMoved()
  const scrolls = room.content > room.view + 1
  const show = useCallback<ShowPart>((node, top, bottom) => {
    const page = scroller.current
    if (!page || !frame.current) return
    frame.current.measureInWindow((_left, viewTop, _width, viewHeight) => {
      node.measureInWindow((_x, nodeTop) => {
        const [over, under] = [nodeTop + top - viewTop, nodeTop + bottom - viewTop - viewHeight]
        const move = over < 0 ? Math.floor(over) : under > 0 ? Math.ceil(Math.min(under, over)) : 0
        if (move !== 0) page.scrollTo({ y: Math.max(0, offset.current + move), animated: false })
      })
    })
  }, [])
  const value = useMemo(() => (scrolls ? show : null), [scrolls, show])
  const page = <PageScrollContext.Provider value={value}>{children}</PageScrollContext.Provider>
  return (
    <View ref={frame} collapsable={false} style={styles.page}>
      <ScrollView ref={scroller} testID="page-grow-scroll" style={styles.page} contentContainerStyle={styles.grow} scrollEnabled={scrolls} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
        onLayout={(event) => { kept.onLayout(event); const view = event.nativeEvent.layout.height; setRoom((now) => (now.view === view ? now : { ...now, view })) }}
        onContentSizeChange={(_width, content) => { setRoom((now) => (now.content === content ? now : { ...now, content })) }}
        onScrollBeginDrag={kept.onScrollBeginDrag}
        onScroll={(event) => { offset.current = event.nativeEvent.contentOffset.y; kept.onScroll(offset.current); moved?.() }}>
        {/* WHY: this scroller turns on only when a part with a least height needs it, and a list that fills the page then scrolls by itself, so the list is no nested list. https://reactnative.dev/docs/virtualizedlist */}
        {ListScroller ? <ListScroller.Provider value={null}>{page}</ListScroller.Provider> : page}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({ page: { flex: 1 }, grow: { flexGrow: 1 } })
