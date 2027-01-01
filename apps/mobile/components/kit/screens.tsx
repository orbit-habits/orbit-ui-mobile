import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View, type FlatList, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { MomentScreenProps, PageScreenProps, SceneSpec, SentenceScreenProps } from '@orbit/shared/contracts/kit'
import { SHELL_CONTENT_MAX_WIDTH, WIDE_DESKTOP_BREAKPOINT, type PaperTone } from '@orbit/shared/theme'
import { deskScene } from '@orbit/shared/utils'
import { KeyboardAwareScrollView, KeyboardAwareView, useKeyboardAvoided } from '@/components/ui/keyboard-aware-scroll-view'
import { useKeyboardOpen } from '@/lib/use-keyboard-open'
import { useKeptListOffset } from '@/hooks/use-kept-list-offset'
import { useRootScrollToTop } from '@/components/shell/root-scroll-context'
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { titleStyle } from '@/lib/theme'
import { BigTitle, PageName } from './big-title'
import { DeskOnSideContext } from './desk-layout'
import { LongScroll } from './long-rows'
import { Paper, usePaperTokens } from './paper'
import { WordInViewContext } from './sentence'
import { SceneSlot, SceneStage, useSceneAnchor, useSceneMoved } from './scene-slot'
import { SIZES } from './sizes'
import { TopInset, useTopInset } from './top-inset'
import { useDeclareMomentPage } from '@/stores/moment-page'
import { useScreen } from './use-screen'
import { markFirstPageShown } from '@/lib/first-page'
import { useBarOff } from './use-bar-off'
import { Ways } from './ways'
import { Lead } from './words'

const SKY = { least: 60, small: 60 }
const ORBIT_ROOM = 44
const ORBIT_ROOM_TYPING = 112
const SKY_SHRINK = 100
const MOMENT_SKY = { least: 52, small: 44 }
const SENTENCE_SHARE = 0.6
const SENTENCE_LEAST = 84
const DESK_LEAST = 270
const FIGURE = { max: 132, small: 0.8, wide: 0.62 }

/** The open space where Orbit stands. A page that fills its window puts it above its words. */
export function Sky({ least = SKY.least, short = SKY.small, onHeight }: Readonly<{ least?: number; short?: number; onHeight?: (height: number) => void }>) {
  const { small } = useScreen()
  const anchor = useSceneAnchor('sky')
  const typing = useKeyboardOpen()
  const moved = useSceneMoved()
  return <View ref={anchor} collapsable={false} pointerEvents="none" testID="sky" onLayout={(event) => { onHeight?.(event.nativeEvent.layout.height); moved?.() }} style={onHeight ? { flexGrow: 1, flexShrink: SKY_SHRINK, flexBasis: small ? short : least, minHeight: 0 } : { flex: 1, minHeight: typing ? 0 : small ? short : least }} />
}

function Screen({ paper = 'page', top, scene, talk, keyboard, column, children }: Readonly<{ paper?: PaperTone; top?: ReactNode; scene?: SceneSpec; talk?: boolean; keyboard?: boolean; column?: boolean; children: ReactNode }>) {
  useDeclareMomentPage(paper === 'moment')
  useLayoutEffect(markFirstPageShown, [])
  const paddingTop = useTopInset()
  const { width } = useScreen()
  const content = column && width >= WIDE_DESKTOP_BREAKPOINT ? styles.column : undefined
  const avoided = useKeyboardAvoided()
  return (
    <SceneStage>
      <TopInset taken>
        <Paper tone={paper} style={[styles.screen, { paddingTop }]}>
          <View style={content}>{top}</View>
          {keyboard ? <KeyboardAwareView style={[styles.screen, content]} behavior="padding" avoidKeyboard={!avoided}>{children}</KeyboardAwareView> : <View style={[styles.screen, content]}>{children}</View>}
          <SceneSlot scene={scene} talk={talk} />
        </Paper>
      </TopInset>
    </SceneStage>
  )
}

function Figure({ children, hidden }: Readonly<{ children: string; hidden?: boolean }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('huge')
  const { width, margin, small } = useScreen()
  const size = Math.min(FIGURE.max * (small ? FIGURE.small : 1), (width - margin * 2) / (children.length * FIGURE.wide))
  return <View ref={anchor} collapsable={false}><Text maxFontSizeMultiplier={1} numberOfLines={1} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? 'no-hide-descendants' : undefined} style={[titleStyle(size), { color: tokens.title }]}>{children}</Text></View>
}

/** One idea: the scene above, its words near the thumb and the ways on. A `long` one holds `LongRows`. */
export function MomentScreen({ figure, figureHidden, title, line, children, ways, side, paper, max = 38, top, scene, talk, announce, bar, long, touch }: Readonly<MomentScreenProps & { long?: boolean; touch?: ReactNode }>) {
  useBarOff(bar === false)
  const { left, right, small } = useScreen()
  const { bottom } = useSafeAreaInsets()
  const { scroller, longScroller, kept } = useKeptScroll()
  const words = { paddingLeft: left, paddingRight: right, gap: SIZES.ask.gap }
  const told = <>
    <BigTitle max={max}>{title}</BigTitle>
    {line ? <Lead>{line}</Lead> : null}
  </>
  const content = <>
    {figure ? <Figure hidden={figureHidden}>{figure}</Figure> : null}
    {announce ? <View collapsable={false} accessibilityLiveRegion="polite" accessibilityRole={announce === 'alert' ? 'alert' : undefined} style={{ gap: SIZES.ask.gap }}>{told}</View> : told}
    {children}
    {side}
  </>
  return (
    <Screen paper={paper} top={top} scene={scene} talk={talk} keyboard column>
      {touch}
      <Sky least={MOMENT_SKY.least} short={MOMENT_SKY.small} />
      {long ? <LongScroll ref={longScroller} onScroll={kept.onScrollEvent} onScrollBeginDrag={kept.onScrollBeginDrag} onLayout={kept.onLayout} style={styles.words} contentContainerStyle={{ paddingBottom: SIZES.ways.top }}><View style={words}>{content}{touch}</View></LongScroll>
        : <ScrollView ref={scroller} onScroll={kept.onScrollEvent} scrollEventThrottle={16} onScrollBeginDrag={kept.onScrollBeginDrag} onLayout={kept.onLayout} style={styles.words} contentContainerStyle={[words, { paddingBottom: SIZES.ways.top }]} keyboardShouldPersistTaps="handled">{content}{touch}</ScrollView>}
      <View pointerEvents={touch ? 'none' : undefined} style={{ paddingLeft: left, paddingRight: right, paddingTop: SIZES.ways.top, paddingBottom: Math.max(small ? SIZES.ways.bottomSmall : SIZES.ways.bottom, bottom + SIZES.ways.topSmall) }}>
        {ways ? <Ways>{ways}</Ways> : null}
      </View>
    </Screen>
  )
}

function useSpaceBelow(bare: boolean) {
  const { bottom } = useSafeAreaInsets()
  const { small } = useScreen()
  // WHY: buttons that end a page with no desk keep the same space below as the ways of a desk, even where the system bar has no inset and the shell reports clearance for a tab bar that this page hides. https://developer.android.com/develop/ui/views/layout/edge-to-edge
  return bare ? Math.max(bottom + SIZES.ways.topSmall, small ? SIZES.ways.bottomSmall : SIZES.ways.bottom) : 0
}

function sentenceRoom(typing: boolean, title: ReactNode, heading: number, page: number, desk: boolean, height: number) {
  return typing ? Math.max(SENTENCE_LEAST, title ? heading + SIZES.ask.gap : 0, page - (desk ? DESK_LEAST : 0)) : height * SENTENCE_SHARE
}

/**
 * The sentence and its desk. A long sentence scrolls: its last words stay in view, or the word that a person changes now.
 * Only the desk shrinks. Yoga gave the natural height to two scrollers that shrink together, so the sentence has a fixed limit.
 */
export function SentenceScreen({ title, sentence, desk, top, scene, talk, bar }: Readonly<SentenceScreenProps>) {
  useBarOff(bar === false)
  const { left, right, small, height, width } = useScreen()
  const wide = width >= WIDE_DESKTOP_BREAKPOINT && Boolean(desk)
  const words = useRef<ScrollView>(null)
  const place = useRef<{ view: number; content: number; word: number | null }>({ view: 0, content: 0, word: null })
  const [sky, setSky] = useState<number | null>(null)
  const [page, setPage] = useState(0)
  const [heading, setHeading] = useState(0)
  const [sentenceHeight, setSentenceHeight] = useState(0)
  const keepTitle = useRef(false)
  const typing = useKeyboardOpen()
  const below = useSpaceBelow(!desk && !typing)
  useLayoutEffect(() => { keepTitle.current = typing && Boolean(title) }, [typing, title])
  const room = sky === null || sky >= (typing ? ORBIT_ROOM_TYPING : ORBIT_ROOM)
  const moved = useSceneMoved()
  const reveal = useCallback(() => {
    const { view, content, word } = place.current
    const end = Math.max(0, content - view)
    words.current?.scrollTo({ y: word === null ? (keepTitle.current ? 0 : end) : Math.min(end, word), animated: false })
    moved?.()
  }, [moved])
  // WHY: the native layout is not settled when the size events arrive, so a first scroll stops short of the end and cuts the last line. https://reactnative.dev/docs/scrollview#scrollto
  const settle = useCallback(() => { reveal(); requestAnimationFrame(reveal) }, [reveal])
  const showWord = useCallback((word: number | null) => { place.current.word = word; settle() }, [settle])
  useEffect(settle, [settle, sentence])
  const most = sentenceRoom(typing, title, heading, page, Boolean(desk), height)
  return (
    <Screen top={top} scene={room ? scene : deskScene(scene)} talk={talk} keyboard>
      <View style={[styles.screen, wide && styles.sentenceWide]} onLayout={(event) => setPage(event.nativeEvent.layout.height)}>
        <View style={[styles.sentenceSide, typing && !wide && page > 0 ? { minHeight: Math.min(sentenceHeight, page / 2) } : null]}>
          <Sky onHeight={setSky} />
          <ScrollView ref={words} style={[styles.sentence, { maxHeight: most }, typing && styles.sentenceTyping]} contentContainerStyle={{ paddingLeft: left, paddingRight: right, paddingTop: typing ? 0 : small ? SIZES.ask.topSmall : SIZES.ask.top, gap: SIZES.ask.gap }} keyboardShouldPersistTaps="handled" onLayout={(event) => { place.current.view = event.nativeEvent.layout.height; settle() }} onContentSizeChange={(_width, content) => { place.current.content = content; setSentenceHeight(content); settle() }}>
            {title ? <View onLayout={(event) => setHeading(event.nativeEvent.layout.height)}><BigTitle>{title}</BigTitle></View> : null}
            <WordInViewContext.Provider value={showWord}>{sentence}</WordInViewContext.Provider>
          </ScrollView>
        </View>
        <View style={[styles.desk, typing && small ? styles.deskTyping : null, { paddingBottom: below }, wide && styles.deskWide]}><DeskOnSideContext.Provider value={wide}>{desk}</DeskOnSideContext.Provider></View>
      </View>
    </Screen>
  )
}

function useScrolled(onScrollTo: ((y: number) => void) | undefined, onKeptScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void) {
  const moved = useSceneMoved()
  return (event: NativeSyntheticEvent<NativeScrollEvent>) => { onKeptScroll(event); moved?.(); onScrollTo?.(event.nativeEvent.contentOffset.y) }
}

/**
 * The scroller of a page and the place that it keeps while a screen covers it.
 * Under a screen with no bars the covered page grows, and Android cuts its offset to the new end: https://github.com/orbit-habits/orbit-tickets/issues/3233
 */
function useKeptScroll() {
  const scroller = useRef<ScrollView>(null)
  const longScroller = useRef<FlatList<string>>(null)
  // WHY: Fabric sends onLayout before the native scroller takes its new height, so a scroll at once is cut to the old end. https://reactnative.dev/architecture/render-pipeline
  const scrollTo = useCallback((offset: number) => requestAnimationFrame(() => {
    scroller.current?.scrollTo({ y: offset, animated: false })
    longScroller.current?.scrollToOffset({ offset, animated: false })
  }), [])
  const place = useKeptListOffset(scrollTo)
  const kept = useMemo(() => ({ ...place, onScrollEvent: (event: NativeSyntheticEvent<NativeScrollEvent>) => place.onScroll(event.nativeEvent.contentOffset.y) }), [place])
  return { scroller, longScroller, kept }
}

/** A page that scrolls. `side` comes after the page, because a phone has one column. A `long` page holds `LongRows`. */
export function PageScreen({ name, title, head, children, side, dock, top, scene, talk, fill, rootId, paper, scrollKey, long, onScrollTo }: Readonly<PageScreenProps & { rootId?: string; paper?: PaperTone; long?: boolean; onScrollTo?: (y: number) => void }>) {
  const { scroller, longScroller, kept } = useKeptScroll()
  useRootScrollToTop(rootId ?? '', useCallback(() => {
    if (!rootId) return
    scroller.current?.scrollTo({ y: 0, animated: false })
    longScroller.current?.scrollToOffset({ offset: 0, animated: false })
  }, [rootId, scroller, longScroller]))
  const { left, right } = useScreen()
  const { bottom } = useSafeAreaInsets()
  const clearance = useShellScrollerClearance()
  const below = useSpaceBelow(clearance === 0)
  const moved = useScrolled(onScrollTo, kept.onScrollEvent)
  const end = clearance === 0 ? bottom + SIZES.scroll.bottom : clearance
  const place = { paddingLeft: left, paddingRight: right, paddingTop: title || head ? 0 : SIZES.scroll.top, paddingBottom: dock ? SIZES.scroll.bottom : end }
  return (
    <Screen paper={paper} top={top} scene={scene} talk={talk} keyboard={fill} column>
      <PageName>{name}</PageName>
      {title || head ? <View style={{ paddingLeft: left, paddingRight: right, paddingBottom: fill ? 0 : SIZES.scroll.top, gap: SIZES.ask.gap }}>{title ? <BigTitle>{title}</BigTitle> : null}{head}</View> : null}
      {fill ? <View style={styles.page}>{children}</View> : long ? <LongScroll key={scrollKey} ref={longScroller} onScroll={moved} onScrollBeginDrag={kept.onScrollBeginDrag} onLayout={kept.onLayout} style={styles.page} contentContainerStyle={place}><>{children}{side}</></LongScroll> : <KeyboardAwareScrollView key={scrollKey} ref={scroller} onScroll={moved} onScrollBeginDrag={kept.onScrollBeginDrag} onLayout={kept.onLayout} scrollEventThrottle={16} style={styles.page} contentContainerStyle={place} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
        {side}
      </KeyboardAwareScrollView>}
      {dock ? <View style={{ paddingLeft: left, paddingRight: right, paddingBottom: below }}>{dock}</View> : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { width: '100%', maxWidth: SHELL_CONTENT_MAX_WIDTH, alignSelf: 'center' },
  sentenceWide: { flexDirection: 'row', alignItems: 'center' },
  sentenceSide: { flex: 1, alignSelf: 'stretch', minHeight: 0 },
  deskWide: { width: '38%', maxWidth: 480, marginTop: 0, maxHeight: '100%' },
  words: { flexGrow: 0, flexShrink: 1 },
  sentence: { flexGrow: 0, flexShrink: 0 },
  sentenceTyping: { flexShrink: 1, minHeight: 0 },
  desk: { marginTop: SIZES.desk.gap, flexShrink: 1, minHeight: 0 },
  deskTyping: { marginTop: 4 },
  page: { flex: 1 },
})
