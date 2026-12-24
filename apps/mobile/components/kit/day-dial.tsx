import { memo, useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import type { DayDialProps, DialHabit } from '@orbit/shared/contracts/kit'
import { DIAL_INNER, dialInnerPath, dialLift, dialPlaces, dialRing, dialRingPath, type DialLayout, type DialPlace } from '@orbit/shared/utils'
import { useScreenReader } from '@/hooks/use-screen-reader'
import { usePrefersReducedMotion } from '@/lib/motion'
import { KIT_FONT_SCALE, kitType, type AppTokensV2 } from '@/lib/theme'
import { useSceneState } from '@/components/scene'
import { HabitCheck, PartDots } from './habit-check'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'
import { Day } from './page-skeleton'
import { useScreen } from './use-screen'

const CENTER = 0.46
const DRAG_STEP = 46
const DRAG_START = 8
const TURN = { duration: 500, dampingRatio: 0.82 }
const FADE = { duration: 200 }
const RING_WIDTH = 220
const HUB_LEFT = 38
// WHY: a screen reader skips a view with no opacity, and each habit of the day stays in its list. https://developer.android.com/reference/android/view/View#setAlpha(float)
const READER_ONLY = 0.01

type Moon = Readonly<{
  habit: DialHabit
  index: number
  front: boolean
  center: number
  place: DialPlace
  start: DialPlace
  room: number
  tokens: AppTokensV2
  small: boolean
  actions: ReturnType<NonNullable<DayDialProps['actions']>>
  checkLabel: string
  onPress: (id: string) => void
  onCheck: (id: string) => void
}>

function Seat({ habit, front, tokens, index }: Readonly<Pick<Moon, 'habit' | 'front' | 'tokens' | 'index'>>) {
  const anchor = useSceneAnchor('moon', index)
  const { live } = useSceneState()
  const drawn = front && live && Boolean(habit.object)
  if (habit.child || habit.step) return <View style={[styles.partSeat, { borderColor: tokens.bg, backgroundColor: tokens.bg }]}><View style={[styles.partDot, { backgroundColor: tokens.fg4 }]} /></View>
  return (
    <View ref={anchor} collapsable={false} style={[front ? styles.frontSeat : styles.seat, front ? null : { backgroundColor: tokens.bg }, habit.done ? styles.doneSeat : null]}>
      <Text accessible={false} importantForAccessibility="no" maxFontSizeMultiplier={1} style={[front ? kitType.frontEmoji : kitType.emoji, drawn ? styles.drawn : null]}>{habit.emoji}</Text>
    </View>
  )
}

function titleType(habit: DialHabit, front: boolean) {
  if (!front) return habit.child ? styles.partTitle : kitType.row
  return habit.child ? kitType.frontPart : kitType.front
}

function MetaWords({ habit, tokens }: Readonly<Pick<Moon, 'habit' | 'tokens'>>) {
  const { parts, late, meta } = habit
  const words = typeof meta === 'string' ? meta : null
  return <>
    {parts?.label}
    {parts && (late || words) ? ' · ' : null}
    {late ? <Text style={[styles.late, { color: tokens.primaryText }]}>{late}</Text> : null}
    {late && words ? ' · ' : null}
    {words}
  </>
}

function MoonMeta({ habit, front, tokens }: Readonly<Pick<Moon, 'habit' | 'front' | 'tokens'>>) {
  const { parts, late, meta } = habit
  if (!parts && !late && !meta) return null
  const own = meta !== undefined && typeof meta !== 'string'
  return (
    <View style={styles.meta}>
      {parts && !habit.expanded ? <PartDots {...parts} /> : null}
      <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.note, front ? styles.frontMeta : null, { color: front ? tokens.fg2 : tokens.fg3 }, styles.metaWords]}><MetaWords habit={habit} tokens={tokens} /></Text>
      {own ? meta : null}
    </View>
  )
}

function MoonWords({ habit, front, tokens }: Readonly<Pick<Moon, 'habit' | 'front' | 'tokens'>>) {
  return (
    <View style={[styles.words, front && (habit.meta || habit.late || habit.parts) ? styles.frontWords : null]}>
      <Text maxFontSizeMultiplier={KIT_FONT_SCALE} numberOfLines={2} style={[titleType(habit, front), { color: habit.done ? tokens.fg3 : tokens.fg1 }]}>{habit.title}</Text>
      <MoonMeta habit={habit} front={front} tokens={tokens} />
    </View>
  )
}

function MoonActions({ actions, tokens }: Readonly<Pick<Moon, 'actions' | 'tokens'>>) {
  return (
    <View style={styles.actions}>
      {actions.map(({ id, label, name, icon: Drawn, onPress }) => (
        <Press key={id} accessibilityRole="button" accessibilityLabel={name ?? label} onPress={onPress} style={styles.action}>
          <View style={[styles.actionFace, { backgroundColor: tokens.bgElev2 }]}><Drawn size={20} strokeWidth={1.8} color={tokens.fg1} /></View>
        </Press>
      ))}
    </View>
  )
}

function MoonCheck({ habit, front, label, onCheck }: Readonly<{ habit: DialHabit; front: boolean; label: string; onCheck: (id: string) => void }>) {
  const mark = habit.loggable === false
  if (mark && !(habit.step && habit.done)) return null
  return <HabitCheck checked={habit.done} label={label} front={front} small={habit.child} onPress={mark ? undefined : () => onCheck(habit.id)} />
}

const DialMoon = memo(function DialMoon({ habit, index, front, center, place, start, room, tokens, small, actions, checkLabel, onPress, onCheck }: Moon) {
  const still = usePrefersReducedMotion()
  const inner = habit.child ? DIAL_INNER : 0
  const x = useSharedValue(start.x + (start === place ? inner : 0))
  const y = useSharedValue(center + start.y)
  const reader = useScreenReader()
  const away = reader ? READER_ONLY : 0
  const shown = useSharedValue(start.hidden ? away : 1)
  const left = place.x + inner
  const top = center + place.y
  useEffect(() => {
    x.value = still ? left : withSpring(left, TURN)
    y.value = still ? top : withSpring(top, TURN)
    const light = place.hidden ? away : 1
    shown.value = still ? light : withTiming(light, FADE)
  }, [away, left, place.hidden, shown, still, top, x, y])
  const placed = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateX: x.value }, { translateY: y.value }] }))
  return (
    <Animated.View pointerEvents={place.hidden && !reader ? 'none' : 'box-none'} accessibilityElementsHidden={place.hidden && !reader} importantForAccessibility={place.hidden && !reader ? 'no-hide-descendants' : 'auto'}
      style={[styles.moon, { width: Math.max(0, room - SIZES.dial.right - left), zIndex: front ? 1 : 0 }, placed]}>
      <View style={styles.line}>
        <Press pressScale={0.98} testID={`dial-habit-${habit.id}`} accessibilityRole="button" accessibilityState={habit.expanded === undefined ? { selected: front } : { selected: front, expanded: habit.expanded }}
          onPress={() => onPress(habit.id)} style={[styles.open, { columnGap: front ? SIZES.dial.gapFront : SIZES.dial.gap }]}>
          <Seat habit={habit} front={front} tokens={tokens} index={index} />
          <MoonWords habit={habit} front={front} tokens={tokens} />
        </Press>
        {place.hidden ? null : <MoonCheck habit={habit} front={front} label={checkLabel} onCheck={onCheck} />}
      </View>
      {front && actions.length > 0 ? <MoonActions actions={actions} tokens={tokens} /> : null}
    </Animated.View>
  )
})

function DialRings({ path, inner, layout, center, color }: Readonly<{ path: string; inner: string; layout: DialLayout; center: number; color: string }>) {
  const still = usePrefersReducedMotion()
  const { radius } = dialRing(layout)
  const y = useSharedValue(center - radius)
  useEffect(() => { y.value = still ? center - radius : withSpring(center - radius, TURN) }, [center, radius, still, y])
  const placed = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  const hub = useSceneAnchor('hub')
  return (
    <Animated.View pointerEvents="none" style={[styles.rings, { height: radius * 2 }, placed]}>
      <Svg width={RING_WIDTH} height={radius * 2} viewBox={`0 ${-radius} ${RING_WIDTH} ${radius * 2}`}>
        <Path d={path} fill="none" stroke={color} strokeWidth={1.5} opacity={0.55} />
        {inner ? <Path d={inner} fill="none" stroke={color} strokeWidth={1.5} opacity={0.9} /> : null}
      </Svg>
      <View ref={hub} collapsable={false} style={[styles.hub, { top: radius }]} />
    </Animated.View>
  )
}

function useDialDrag(ids: readonly string[], frontIndex: number, onFront: (id: string) => void) {
  const held = useRef({ x: 0, y: 0, index: 0 })
  const moved = ({ nativeEvent }: GestureResponderEvent) => ({ x: nativeEvent.pageX - held.current.x, y: nativeEvent.pageY - held.current.y })
  return {
    onStartShouldSetResponderCapture: ({ nativeEvent }: GestureResponderEvent) => {
      held.current = { x: nativeEvent.pageX, y: nativeEvent.pageY, index: frontIndex }
      return false
    },
    onMoveShouldSetResponderCapture: (event: GestureResponderEvent) => {
      const { x, y } = moved(event)
      return Math.abs(y) > DRAG_START && Math.abs(y) > Math.abs(x)
    },
    onResponderTerminationRequest: () => false,
    onResponderMove: (event: GestureResponderEvent) => {
      const next = ids[Math.max(0, Math.min(ids.length - 1, held.current.index - Math.trunc(moved(event).y / DRAG_STEP)))]
      if (next !== undefined && next !== ids[frontIndex]) onFront(next)
    },
  }
}

const NO_ACTIONS: ReturnType<NonNullable<DayDialProps['actions']>> = []

/** The day turns round Orbit. A drag or a tap on a habit brings it to the front. */
export function DayDial({ habits, front, onFront, onOpen, onToggleParts, onCheck, actions, checkLabel, label }: Readonly<DayDialProps>) {
  const tokens = usePaperTokens()
  const { small } = useScreen()
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const layout: DialLayout = small ? 'small' : 'phone'
  const frontIndex = Math.max(0, habits.findIndex((habit) => habit.id === front))
  const parts = habits.map((habit) => Boolean(habit.child))
  const places = dialPlaces(parts, frontIndex, layout)
  const center = room.height * CENTER - dialLift(places, layout, habits.map((habit) => Boolean(habit.step)), frontIndex)
  const ids = habits.map((habit) => habit.id)
  const drag = useDialDrag(ids, frontIndex, onFront)
  const press = (id: string) => {
    const habit = habits.find((item) => item.id === id)
    if (id !== habits[frontIndex]?.id) onFront(id)
    else if (habit?.expanded !== undefined) onToggleParts(id)
    else onOpen(id)
  }
  const home = (index: number) => {
    let at = index
    while (parts[at] && at > 0) at -= 1
    return places[at]!
  }
  return (
    <View {...drag} testID="day-dial" accessibilityRole="list" accessibilityLabel={label} style={styles.dial}
      onLayout={(event) => { const { width, height } = event.nativeEvent.layout; setRoom((now) => now.width === width && now.height === height ? now : { width, height }) }}>
      {room.height > 0 ? <>
        <DialRings path={dialRingPath(layout)} inner={dialInnerPath(parts, places, frontIndex, layout)} layout={layout} center={center} color={tokens.fg4} />
        {habits.map((habit, index) => (
          <DialMoon key={habit.id} habit={habit} index={index} front={index === frontIndex} center={center} place={places[index]!} start={habit.child ? home(index) : places[index]!} room={room.width} tokens={tokens} small={small}
            actions={index === frontIndex ? actions?.(habit.id) ?? NO_ACTIONS : NO_ACTIONS} checkLabel={checkLabel(habit.id)} onPress={press} onCheck={onCheck} />
        ))}
      </> : <Day />}
    </View>
  )
}

const styles = StyleSheet.create({
  dial: { flex: 1, minHeight: 0, overflow: 'hidden' },
  rings: { position: 'absolute', left: 0, top: 0, width: RING_WIDTH },
  hub: { position: 'absolute', left: HUB_LEFT, width: 1, height: 1 },
  moon: { position: 'absolute', left: 0, top: -SIZES.dial.seat },
  line: { flexDirection: 'row', alignItems: 'center', height: SIZES.dial.seat * 2 },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  seat: { width: 34, height: 34, marginLeft: -16, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  frontSeat: { width: 64, height: 64, marginLeft: -32, alignItems: 'center', justifyContent: 'center' },
  doneSeat: { opacity: 0.45 },
  partSeat: { width: 21, height: 21, marginLeft: -SIZES.dial.part, borderRadius: SIZES.dial.part, alignItems: 'center', justifyContent: 'center' },
  partDot: { width: SIZES.dial.dot, height: SIZES.dial.dot, borderRadius: SIZES.dial.dot / 2 },
  drawn: { opacity: 0 },
  words: { flex: 1, minWidth: 0 },
  frontWords: { alignSelf: 'flex-end', marginBottom: 4 },
  partTitle: { ...kitType.row, fontSize: 15, lineHeight: 20 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaWords: { flexShrink: 1 },
  late: { fontFamily: 'Geist_500Medium' },
  frontMeta: { fontSize: 15, lineHeight: 21 },
  actions: { position: 'absolute', left: SIZES.dial.actionsLeft, top: SIZES.dial.actionsTop, flexDirection: 'row', columnGap: SIZES.dial.actionGap },
  action: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  actionFace: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
