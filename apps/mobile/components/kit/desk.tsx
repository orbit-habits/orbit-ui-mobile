import { Children, useContext, useEffect, useRef, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { DeskProps } from '@orbit/shared/contracts/kit'
import { DESK_RADIUS } from '@orbit/shared/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useKeyboardOpen } from '@/lib/use-keyboard-open'
import { DeskRowsProvider, useWholeRows } from './desk-rows'
import { DeskOnSideContext } from './desk-layout'
import { PaperScope, usePaperTokens } from './paper'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'
import { useScreen } from './use-screen'
import { Ways } from './ways'
import { Caption } from './words'

const RISE = { duration: 420, easing: Easing.bezier(0.16, 1, 0.3, 1) }
const ABOVE_SYSTEM_BAR = 8
const DESK_SHARE = 0.55

function captionFor(note: DeskProps['note'], typing: boolean, small: boolean) {
  return note && !(typing && small) ? note : null
}

function DeskPaper({ note, ways, children }: Readonly<DeskProps>) {
  const tokens = usePaperTokens()
  const { left: paddingLeft, right: paddingRight, small } = useScreen()
  const side = useContext(DeskOnSideContext)
  const { bottom } = useSafeAreaInsets()
  const still = usePrefersReducedMotion()
  const anchor = useSceneAnchor('desk')
  const typing = useKeyboardOpen()
  const away = useSharedValue(still ? 0 : SIZES.desk.rise)
  useEffect(() => {
    away.value = still ? 0 : withTiming(0, RISE)
    return () => cancelAnimation(away)
  }, [away, still])
  const place = useAnimatedStyle(() => ({ transform: [{ translateY: away.value }] }))
  const below = small ? SIZES.desk.bottomSmall : SIZES.desk.bottom
  const caption = captionFor(note, typing, small)
  return (
    <Animated.View style={[styles.place, place]}>
      {!side ? <View style={[styles.under, { backgroundColor: tokens.bg }]} /> : null}
      <View ref={anchor} collapsable={false} testID="desk" style={[styles.desk, side && { borderRadius: DESK_RADIUS }, { backgroundColor: tokens.bg, paddingLeft, paddingRight, paddingTop: small ? (typing ? ABOVE_SYSTEM_BAR : SIZES.desk.topSmall) : SIZES.desk.top, paddingBottom: typing ? ABOVE_SYSTEM_BAR + (small ? 0 : below / 2) : Math.max(below, bottom + ABOVE_SYSTEM_BAR), gap: small ? SIZES.desk.gapSmall : SIZES.desk.gap }]}>
        {caption ? <Caption>{caption}</Caption> : null}
        <DeskScroll basis={`${typing}:${caption ?? ''}`} typing={typing}>{children}</DeskScroll>
        {ways ? <View style={styles.ways}><Ways>{ways}</Ways></View> : null}
      </View>
    </Animated.View>
  )
}

function DeskScroll({ basis, typing, children }: Readonly<{ basis: string; typing: boolean; children: ReactNode }>) {
  const { left: paddingLeft, right: paddingRight, small, height } = useScreen()
  const { frame, content, register, end, onLayout, onContentSizeChange } = useWholeRows(`${basis}:${height}`)
  const scroll = useRef<ScrollView>(null)
  const contentHeight = useRef(0)
  const toEnd = () => requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: false }))
  const follow = (width: number, next: number) => {
    if (typing && next > contentHeight.current + 0.5) toEnd()
    contentHeight.current = next
    onContentSizeChange(width, next)
  }
  const gap = small ? SIZES.desk.gapSmall : SIZES.desk.gap
  return (
    <View ref={frame} collapsable={false} onLayout={onLayout} style={[styles.answers, { maxHeight: height * DESK_SHARE, marginLeft: -paddingLeft, marginRight: -paddingRight }]}>
      <ScrollView ref={scroll} style={[styles.answers, end === null ? null : { maxHeight: end }]} contentContainerStyle={{ paddingLeft, paddingRight }} onContentSizeChange={follow} onLayout={() => { if (typing) toEnd() }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View ref={content} collapsable={false} style={{ gap }}>
          <DeskRowsProvider value={register}>{children}</DeskRowsProvider>
        </View>
      </ScrollView>
    </View>
  )
}

function WaysOnPage({ children }: Readonly<{ children: ReactNode }>) {
  const { left, right, small } = useScreen()
  const { bottom } = useSafeAreaInsets()
  const below = Math.max(small ? SIZES.ways.bottomSmall : SIZES.ways.bottom, bottom + SIZES.ways.topSmall)
  return <View style={{ paddingLeft: left, paddingRight: right, paddingBottom: below }}><Ways>{children}</Ways></View>
}

/** The desk: the opposite paper at the bottom, where each answer is near the thumb. Ways with no answer stand on the page, under the words. */
export function Desk({ note, ways, children }: Readonly<DeskProps>) {
  if (!note && Children.toArray(children).length === 0) return ways ? <WaysOnPage>{ways}</WaysOnPage> : null
  return (
    <PaperScope tone="flip">
      <DeskPaper note={note} ways={ways}>{children}</DeskPaper>
    </PaperScope>
  )
}

const styles = StyleSheet.create({
  place: { flexShrink: 1, minHeight: 0 },
  answers: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  desk: { flexShrink: 1, minHeight: 0, borderTopLeftRadius: DESK_RADIUS, borderTopRightRadius: DESK_RADIUS },
  under: { position: 'absolute', left: 0, right: 0, bottom: -SIZES.desk.rise, height: SIZES.desk.rise },
  ways: { paddingTop: SIZES.ways.desk },
})
