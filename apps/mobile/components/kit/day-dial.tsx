import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextProps, type TextStyle } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { cancelAnimation, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import Svg, { Path } from 'react-native-svg'
import type { DayDialProps, DialFact, DialHabit, DialMoon as DialEntry } from '@orbit/shared/contracts/kit'
import { DIAL_CENTER, DIAL_COAST_SECONDS, DIAL_FRONT_ROOM, DIAL_LEAVE_FRONT, DIAL_MARGIN, dialEdges, dialGroups, dialInset, dialLeave, dialTitleSize, dialLeast, dialLift, dialPlaces, dialRing, dialRingPath, dialSpan, dialTight, type DialGroup, type DialLayout, type DialPlace } from '@orbit/shared/utils'
import { useScreenReader } from '@/hooks/use-screen-reader'
import { usePrefersReducedMotion } from '@/lib/motion'
import { KIT_FONT_SCALE, kitType, type AppTokensV2 } from '@/lib/theme'
import { SMALL_SCREEN, WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { useSceneLive } from '@/components/scene'
import { ListChecks } from '@/components/ui/icons'
import { HabitCheck, PartDots } from './habit-check'
import { HabitMark } from './habit-mark'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { useSceneAnchor, useSceneMoved } from './scene-slot'
import { SIZES } from './sizes'
import { Day } from './page-skeleton'
import { usePageScroll } from './page-scroll'
import { useScreen } from './use-screen'

const AnimatedPath = Animated.createAnimatedComponent(Path)
const DRAG_START = 8
const DRAG_SIDE = 24
const SETTLED_AFTER = 700
const JUMP = 4
const SETTLE = { stiffness: 169, damping: 21, mass: 1 }
const NO_FACTS: readonly DialFact[] = []
const RING_WIDTH = 240
const LIGHT_BAND = 16
const SEAT_REACH = 8
const FRONT_SEAT = 64
const FRONT_WORDS_END = 23
const ACTION_SIZE = 44
const FRONT_ACTIONS_END = 69
const MIDDLE_BAND = 40
// WHY: a screen reader skips a view with no opacity, and each habit of the day stays in its list. https://developer.android.com/reference/android/view/View#setAlpha(float)
const READER_ONLY = 0.01

interface Seats {
  base: number
  lifts: readonly number[]
  extras: readonly number[]
  rows: readonly (readonly number[])[]
}

const BEFORE = [-1e4] as const
const AFTER = [1e4] as const

type Moon = Readonly<{
  habit: DialHabit
  index: number
  front: boolean
  pos: SharedValue<number>
  seats: Seats
  row: readonly number[]
  homeRow: readonly number[] | undefined
  fresh: boolean
  place: DialPlace
  layout: DialLayout
  edges: readonly [number, number]
  room: number
  height: number
  tokens: AppTokensV2
  actions: ReturnType<NonNullable<DayDialProps['actions']>>
  checkLabel: string
  onPress: (id: string) => void
  onCheck: (id: string) => void
}>

function sample(list: readonly number[], at: number) {
  'worklet'
  const t = Math.max(0, Math.min(list.length - 1, at))
  const low = Math.floor(t)
  const next = Math.min(low + 1, list.length - 1)
  return list[low]! + (list[next]! - list[low]!) * (t - low)
}

function Seat({ habit, front, tokens, index, reserve }: Readonly<Pick<Moon, 'habit' | 'front' | 'tokens' | 'index'> & { reserve: boolean }>) {
  const anchor = useSceneAnchor('moon', index)
  const live = useSceneLive()
  const drawn = front && live && Boolean(habit.object)
  const point = habit.step || (habit.depth && !front)
  if (point) return <View style={[styles.partSeat, { borderColor: tokens.bg, backgroundColor: tokens.bg }]}><View style={[styles.partDot, { backgroundColor: tokens.fg4 }]} /></View>
  return (
    <View ref={anchor} collapsable={false} style={[front ? styles.frontSeat : styles.seat, reserve && (habit.depth ? styles.partMark : styles.raisedMark), front ? null : { backgroundColor: tokens.bg }, habit.done ? styles.doneSeat : null, drawn ? styles.drawn : null]}>
      <HabitMark emoji={habit.emoji} title={habit.title} size={front ? 'front' : 'moon'} />
    </View>
  )
}

function titleType(habit: DialHabit, front: boolean) {
  if (!front) return habit.depth ? styles.partTitle : kitType.row
  return habit.depth ? kitType.frontPart : kitType.front
}

function titleStyle(habit: DialHabit, front: boolean, room: number, fontScale: number): StyleProp<TextStyle> {
  const type = titleType(habit, front)
  const size = front ? dialTitleSize(habit.title, type.fontSize, room / Math.min(fontScale, KIT_FONT_SCALE)) : type.fontSize
  return size < type.fontSize ? [type, { fontSize: size, lineHeight: Math.round(size * 1.13) }] : type
}

function MoonTitle({ habit, front, style, onTextLayout }: Readonly<{ habit: DialHabit; front: boolean; style: StyleProp<TextStyle>; onTextLayout?: TextProps['onTextLayout'] }>) {
  return <Text maxFontSizeMultiplier={KIT_FONT_SCALE} numberOfLines={front ? 2 : 1} adjustsFontSizeToFit={Boolean(habit.step)} minimumFontScale={0.8} style={style} onTextLayout={onTextLayout}>{habit.title}</Text>
}

function groupRoom(room: number, radius: number, ringX: number, inset: number) {
  return Math.max(0, room - SIZES.dial.right - ringX - radius - SIZES.dial.check - inset)
}

function frontWordRoom(group: number, end: number, mark = FRONT_SEAT / 2) {
  return group - mark - SIZES.dial.gapFront - end
}

function Fact({ fact, first, type, color, tokens }: Readonly<{ fact: DialFact; first: boolean; type: StyleProp<TextStyle>; color: string; tokens: AppTokensV2 }>) {
  const loud = fact.kind === 'late' ? tokens.primaryText : fact.kind === 'slip' ? tokens.statusBadText : null
  return (
    <View style={[styles.fact, fact.kind === 'description' ? styles.factOfPerson : null]}>
      {first ? null : <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[type, styles.point, { color }]}>·</Text>}
      {fact.kind === 'checklist' ? <ListChecks size={16} strokeWidth={1.5} color={color} /> : null}
      <Text numberOfLines={1} maxFontSizeMultiplier={KIT_FONT_SCALE} style={[type, styles.factWords, { color: loud ?? color }, loud ? styles.loud : null]}>{fact.text}</Text>
    </View>
  )
}

function MoonFacts({ habit, front, tokens }: Readonly<Pick<Moon, 'habit' | 'front' | 'tokens'>>) {
  const { fontScale, width } = useWindowDimensions()
  const { parts, facts = NO_FACTS } = habit
  if (!parts && facts.length === 0) return null
  const large = front && width >= SMALL_SCREEN.width
  const type = [kitType.note, large ? styles.frontMeta : null]
  const color = front ? tokens.fg2 : tokens.fg3
  const line = (large ? styles.frontMeta : kitType.note).lineHeight * Math.min(fontScale, KIT_FONT_SCALE)
  return (
    <View testID="dial-facts" style={[styles.facts, { height: line }]}>
      {parts ? <View style={styles.fact}>{habit.expanded ? null : <PartDots {...parts} />}<Text numberOfLines={1} maxFontSizeMultiplier={KIT_FONT_SCALE} style={[type, styles.factWords, { color }]}>{parts.label}</Text></View> : null}
      {facts.map((fact, place) => <Fact key={fact.kind} fact={fact} first={place === 0 && !parts} type={type} color={color} tokens={tokens} />)}
    </View>
  )
}

function MoonWords({ habit, front, reserve, below, room, tokens }: Readonly<Pick<Moon, 'habit' | 'front' | 'room' | 'tokens'> & { reserve: boolean; below: boolean }>) {
  const { fontScale } = useWindowDimensions()
  const words = (
    <View style={[below ? styles.wordsUp : styles.words, reserve && !below ? styles.reserve : null]}>
      <MoonTitle habit={habit} front={front} style={[titleStyle(habit, front, room, fontScale), { color: habit.done ? tokens.fg3 : tokens.fg1 }]} />
      <MoonFacts habit={habit} front={front} tokens={tokens} />
    </View>
  )
  return below ? <View style={styles.wordsAbove}>{words}</View> : words
}

function MoonActions({ actions, tokens }: Readonly<Pick<Moon, 'actions' | 'tokens'>>) {
  return (
    <View style={styles.actions}>
      {actions.map(({ id, label, icon: Drawn, onPress }) => (
        <Press key={id} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.action}>
          <View style={[styles.actionFace, { backgroundColor: tokens.bgElev2 }]}><Drawn size={20} strokeWidth={1.8} color={tokens.fg1} /></View>
        </Press>
      ))}
    </View>
  )
}

function MoonCheck({ habit, front, label, onCheck }: Readonly<{ habit: DialHabit; front: boolean; label: string; onCheck: (id: string) => void }>) {
  const mark = habit.loggable === false
  if (mark && !(habit.step && habit.done)) return null
  return <HabitCheck dial checked={habit.done} label={label} front={front} small={Boolean(habit.depth)} slip={habit.slip} onPress={mark ? undefined : () => onCheck(habit.id)} />
}

const DialMoon = memo(function DialMoon({ habit, index, front, pos, seats, row, homeRow, fresh, place, layout, edges, room, height, tokens, actions, checkLabel, onPress, onCheck }: Moon) {
  const still = usePrefersReducedMotion()
  const reader = useScreenReader()
  const inner = dialInset(habit.depth ?? 0, layout)
  const { radius, x: ringX } = dialRing(layout)
  const [above, below] = edges
  const { base, lifts, extras } = seats
  const middle = DIAL_CENTER[layout] * height
  const opening = useSharedValue(fresh && !still ? 0 : 1)
  useEffect(() => { if (opening.value < 1) opening.value = withSpring(1, SETTLE) }, [opening])
  const lift = useDerivedValue(() => sample(lifts, pos.value - base))
  const y = useDerivedValue(() => {
    const own = sample(row, pos.value - base)
    if (!homeRow) return own
    const home = sample(homeRow, pos.value - base)
    return home + (own - home) * opening.value
  })
  const lit = useAnimatedStyle(() => {
    const extra = sample(extras, pos.value - base)
    const top = middle - lift.value - DIAL_MARGIN
    const bottom = height - middle + lift.value - DIAL_MARGIN
    const edgeBand = Math.max(2, LIGHT_BAND - extra)
    const light = Math.max(0, Math.min(1, (y.value + above + extra) / LIGHT_BAND, (below + extra - y.value) / LIGHT_BAND, (y.value + top) / edgeBand, (bottom - y.value) / edgeBand))
    return { opacity: reader ? Math.max(light, READER_ONLY) : light, transform: [{ translateY: middle - height / 2 - lift.value + y.value }] }
  })
  const across = useAnimatedStyle(() => ({ transform: [{ translateX: ringX + Math.sqrt(Math.max(0, radius * radius - y.value * y.value)) + inner }] }))
  const { width } = useWindowDimensions()
  const end = width < SMALL_SCREEN.width ? SIZES.dial.endSmall : SIZES.dial.end
  const reserve = front && actions.length > 0
  const underCheck = reserve && Boolean(habit.depth)
  const groupWidth = groupRoom(room, radius, ringX, inner)
  const away = place.hidden && !reader
  return (
    <Animated.View pointerEvents={away ? 'none' : 'box-none'} accessibilityElementsHidden={away} importantForAccessibility={away ? 'no-hide-descendants' : 'auto'}
      style={[styles.moon, { width: room - SIZES.dial.right, zIndex: front ? 1 : 0 }, lit]}>
      <Animated.View style={[styles.group, underCheck ? styles.groupBelow : null, { width: groupWidth }, across]}>
        <Press pressScale={0.98} testID={`dial-habit-${habit.id}`} accessibilityRole="button" accessibilityLabel={habit.spoken} accessibilityState={habit.expanded === undefined ? { selected: front } : { selected: front, expanded: habit.expanded }}
          onPress={() => onPress(habit.id)} style={[styles.open, reserve && !underCheck && styles.aboveActions, { columnGap: front ? SIZES.dial.gapFront : SIZES.dial.gap, paddingEnd: front ? end : 0 }]}>
          <Seat habit={habit} front={front} tokens={tokens} index={index} reserve={reserve} />
          <MoonWords habit={habit} front={front} reserve={reserve} below={underCheck} room={frontWordRoom(groupWidth, end)} tokens={tokens} />
        </Press>
        {reserve ? <MoonActions actions={actions} tokens={tokens} /> : null}
      </Animated.View>
      <MoonCheck habit={habit} front={front} label={checkLabel} onCheck={onCheck} />
    </Animated.View>
  )
})

function InnerOrbit({ group, from: start, seats, pos, layout, height, edges, color }: Readonly<{ group: DialGroup; from: number; seats: Seats; pos: SharedValue<number>; layout: DialLayout; height: number; edges: readonly [number, number]; color: string }>) {
  const { radius, x: ringX } = dialRing(layout)
  const { base, lifts, extras, rows } = seats
  const [above, below] = edges
  const middle = DIAL_CENTER[layout] * height
  const rowOf = (index: number) => (index < start ? BEFORE : rows[index - start] ?? AFTER)
  const [home, first, last] = [rowOf(group.home), rowOf(group.first), rowOf(group.last)]
  const homeSeat = group.home
  const inset = dialInset(group.depth, layout)
  const homeInset = dialInset(group.depth - 1, layout)
  const leave = dialLeave(group.depth - 1)
  const drawn = useAnimatedProps(() => {
    const at = pos.value - base
    const lift = sample(lifts, at)
    const extra = sample(extras, at)
    const low = -Math.min(above + extra, middle - lift - DIAL_MARGIN)
    const high = Math.min(below + extra, height - middle + lift - DIAL_MARGIN)
    const yHome = sample(home, at)
    const yFirst = sample(first, at)
    const yLast = sample(last, at)
    if (yLast < low || yFirst > high) return { d: '' }
    const a = Math.max(yFirst, low)
    const b = Math.min(yLast, high)
    const xHome = ringX + Math.sqrt(Math.max(0, radius * radius - yHome * yHome)) + homeInset
    const xa = ringX + Math.sqrt(Math.max(0, radius * radius - a * a)) + inset
    const xb = ringX + Math.sqrt(Math.max(0, radius * radius - b * b)) + inset
    const from = yHome + leave + (DIAL_LEAVE_FRONT - leave) * Math.max(0, 1 - Math.abs(homeSeat - pos.value))
    const leaves = yHome >= low && from < a
    const start = leaves
      ? 'M' + (xHome + 6).toFixed(1) + ' ' + from.toFixed(1) + 'C' + (xHome + 12).toFixed(1) + ' ' + (from + (a - from) * 0.5).toFixed(1) + ' ' + xa.toFixed(1) + ' ' + (from + (a - from) * 0.3).toFixed(1) + ' ' + xa.toFixed(1) + ' ' + a.toFixed(1)
      : 'M' + xa.toFixed(1) + ' ' + a.toFixed(1)
    return { d: b - a < 0.5 ? start : start + 'A' + radius + ' ' + radius + ' 0 0 1 ' + xb.toFixed(1) + ' ' + b.toFixed(1) }
  })
  return <AnimatedPath animatedProps={drawn} fill="none" stroke={color} strokeWidth={1.5} opacity={0.9} />
}

function DialRings({ path, groups, from, seats, pos, layout, height, edges, color }: Readonly<{ path: string; groups: readonly DialGroup[]; from: number; seats: Seats; pos: SharedValue<number>; layout: DialLayout; height: number; edges: readonly [number, number]; color: string }>) {
  const { radius } = dialRing(layout)
  const middle = DIAL_CENTER[layout] * height
  const { base, lifts } = seats
  const placed = useAnimatedStyle(() => ({ transform: [{ translateY: middle - sample(lifts, pos.value - base) - radius }] }))
  const hub = useSceneAnchor('hub')
  return (
    <Animated.View pointerEvents="none" style={[styles.rings, { height: radius * 2 }, placed]}>
      <Svg width={RING_WIDTH} height={radius * 2} viewBox={`0 ${-radius} ${RING_WIDTH} ${radius * 2}`}>
        <Path d={path} fill="none" stroke={color} strokeWidth={1.5} opacity={0.55} />
        {groups.map((group) => <InnerOrbit key={group.home} group={group} from={from} seats={seats} pos={pos} layout={layout} height={height} edges={edges} color={color} />)}
      </Svg>
      <View ref={hub} collapsable={false} style={[styles.hub, { top: radius }]} />
      {/* WHY: a flow taps the habit in front where Orbit stands, and the hub is one point wide. https://github.com/orbit-habits/orbit-tickets/issues/3204 */}
      <View testID="dial-middle" collapsable={false} style={[styles.middle, { top: radius - MIDDLE_BAND }]} />
    </Animated.View>
  )
}

const NO_ACTIONS: ReturnType<NonNullable<DayDialProps['actions']>> = []

function seatsOf(habits: readonly DialEntry[], frontIndex: number, layout: DialLayout, span: { from: number; to: number }, height: number, extraOf: (id: string) => number) {
  const depthOf = (index: number) => habits[index]?.depth ?? 0
  const isStep = (index: number) => Boolean(habits[index]?.step)
  const base = Math.max(0, frontIndex - SEAT_REACH)
  const rows: number[][] = Array.from({ length: span.to - span.from + 1 }, () => [])
  const lifts: number[] = []
  const extras: number[] = []
  const ring = dialRing(layout)
  let places: DialPlace[] = []
  for (let seat = base; seat <= Math.min(habits.length - 1, frontIndex + SEAT_REACH); seat += 1) {
    const extra = extraOf(habits[seat]!.id)
    const here = dialPlaces(depthOf, seat, layout, span, ring, extra)
    here.forEach((place, k) => rows[k]!.push(place.y))
    lifts.push(dialLift(here, layout, isStep, seat, span.from, height, extra))
    extras.push(extra)
    if (seat === frontIndex) places = here
  }
  return { seats: { base, lifts, extras, rows } satisfies Seats, places }
}

function useFrontTitles(habits: readonly (DialHabit | undefined)[], room: number, layout: DialLayout) {
  const { width, fontScale } = useWindowDimensions()
  const end = width < SMALL_SCREEN.width ? SIZES.dial.endSmall : SIZES.dial.end
  const [{ extras, ready }, setMeasurements] = useState(() => ({
    extras: new Map<string, { key: string; extra: number }>(),
    ready: false,
  }))
  const titles = useMemo(() => {
    const { radius, x } = dialRing(layout)
    return habits.flatMap((habit) => {
      if (!habit?.title) return []
      const group = groupRoom(room, radius, x, dialInset(habit.depth ?? 0, layout))
      const words = frontWordRoom(group, end)
      const width = Math.max(1, habit.step ? frontWordRoom(group, end, SIZES.dial.part) : words)
      const key = JSON.stringify([habit.title, habit.depth ?? 0, Boolean(habit.step), width, fontScale, words])
      return [{ habit, width, key, style: titleStyle(habit, true, words, fontScale) }]
    })
  }, [habits, layout, room, end, fontScale])
  const measured = useCallback((id: string, key: string, extra: number) => {
    setMeasurements((now) => {
      const previous = now.extras.get(id)
      if (previous?.key === key && previous.extra === extra) return now
      const extras = new Map(now.extras).set(id, { key, extra })
      const ready = now.ready || titles.every((title) => extras.get(title.habit.id)?.key === title.key)
      return { extras, ready }
    })
  }, [titles])
  const extraOf = useCallback((id: string) => extras.get(id)?.extra ?? 0, [extras])
  return { ready: ready || (room > 0 && titles.length === 0), extraOf, measured, titles }
}

const TitleProbe = memo(function TitleProbe({ habit, width, style, signature, measure }: Readonly<{ habit: DialHabit; width: number; style: StyleProp<TextStyle>; signature: string; measure: (id: string, key: string, extra: number) => void }>) {
  return <MoonTitle habit={habit} front style={[style, { width }]} onTextLayout={({ nativeEvent: { lines } }) => {
    const [first, second] = lines
    measure(habit.id, signature, first && second ? (second.y - first.y) / 2 : 0)
  }} />
})

/** The day turns round Orbit. A drag, a flick or a tap on a habit brings it to the front. One number, `pos`, moves on the UI thread, and only the habits near the front are drawn. */
export function DayDial({ habits, habitOf, front, onFront, onOpen, onToggleParts, onCheck, actions, checkLabel, label }: Readonly<DayDialProps>) {
  const tokens = usePaperTokens()
  const still = usePrefersReducedMotion()
  const { small, width, height } = useScreen()
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const layout: DialLayout = width >= 600 && width < 1024 && height >= 960 ? 'tall' : small ? 'small' : 'phone'
  const frontIndex = Math.max(0, habits.findIndex((habit) => habit.id === front))
  const span = dialSpan(habits.length, frontIndex)
  const depthOf = (index: number) => habits[index]?.depth ?? 0
  const tight = dialTight(depthOf, layout, span)
  const edges = useMemo(() => dialEdges(layout, tight), [layout, tight])
  const shown = useMemo(() => habits.slice(span.from, span.to + 1).map(({ id }) => habitOf(id)), [habits, habitOf, span.from, span.to])
  const { ready, extraOf, measured, titles } = useFrontTitles(shown, room.width, layout)
  const { seats, places } = useMemo(() => seatsOf(habits, frontIndex, layout, span, room.height, extraOf), [habits, frontIndex, layout, span.from, span.to, room.height, extraOf]) // eslint-disable-line react-hooks/exhaustive-deps -- `span` follows `habits` and `frontIndex`
  const groups = useMemo(() => dialGroups((index) => habits[index]?.depth ?? 0, habits.length, span), [habits, span.from, span.to]) // eslint-disable-line react-hooks/exhaustive-deps -- `span` follows `habits` and `frontIndex`
  const armed = useSharedValue(false)
  useEffect(() => { armed.value = ready }, [armed, ready])

  const pos = useSharedValue(frontIndex)
  const turning = useSharedValue(false)
  const mine = useRef(new Set<number>())
  const latest = useRef({ habits, habitOf, frontIndex, onFront, onOpen, onToggleParts, onCheck })
  useLayoutEffect(() => { latest.current = { habits, habitOf, frontIndex, onFront, onOpen, onToggleParts, onCheck } })
  const turned = useRef((index: number) => {
    const id = latest.current.habits[index]?.id
    if (id === undefined) return
    mine.current.add(index)
    latest.current.onFront(id)
  }).current
  useAnimatedReaction(() => Math.round(pos.value), (now, before) => { if (turning.value && before !== null && now !== before) scheduleOnRN(turned, now) })
  const last = Math.max(0, habits.length - 1)
  const step = dialRing(layout).steps[1]
  // WHY: each worklet reads its own copy of a plain object, so the start of a drag must be a shared value. https://docs.swmansion.com/react-native-worklets/docs/fundamentals/closures/
  const from = useSharedValue(0)
  const goal = useSharedValue(frontIndex)
  const drag = useMemo(() => {
    return Gesture.Pan().activeOffsetY([-DRAG_START, DRAG_START]).failOffsetX([-DRAG_SIDE, DRAG_SIDE])
      .onStart((event) => {
        cancelAnimation(pos)
        turning.value = true
        from.value = pos.value + event.translationY / step
        goal.value = Math.round(pos.value)
      })
      .onUpdate((event) => {
        pos.value = Math.max(0, Math.min(last, from.value - event.translationY / step))
        goal.value = Math.round(pos.value)
      })
      .onEnd((event) => {
        const speed = -event.velocityY / step
        goal.value = Math.max(0, Math.min(last, Math.round(pos.value + speed * DIAL_COAST_SECONDS)))
        if (still) { pos.value = goal.value; turning.value = false } else pos.value = withSpring(goal.value, { ...SETTLE, velocity: speed }, (done) => { if (done) turning.value = false })
      })
  }, [pos, from, goal, turning, step, last, still])
  // WHY: `goal` is where the dial stops, the target of its spring or the habit under the finger. A spring runs to its target until `cancelAnimation`, so a list that changes while the dial turns compares the front with `goal`, not with the place that the dial passes. https://docs.swmansion.com/react-native-reanimated/docs/core/cancelAnimation
  useLayoutEffect(() => {
    if (goal.value === frontIndex) { mine.current.clear(); return }
    if (mine.current.has(frontIndex)) return
    turning.value = false
    cancelAnimation(pos)
    const from = Math.abs(frontIndex - pos.value) > JUMP ? frontIndex - Math.sign(frontIndex - pos.value) * JUMP : pos.value
    pos.value = from
    goal.value = frontIndex
    pos.value = still ? frontIndex : withSpring(frontIndex, SETTLE)
  }, [frontIndex, pos, goal, turning, still])
  const sceneMoved = useSceneMoved()
  useEffect(() => {
    if (!ready) return
    sceneMoved?.()
    const settled = setTimeout(() => sceneMoved?.(), SETTLED_AFTER)
    return () => { clearTimeout(settled) }
  }, [ready, room.height, frontIndex, sceneMoved])

  const dial = useRef<View>(null)
  const showPart = usePageScroll()
  const seen = useRef({ showPart, height: room.height, middle: 0 })
  useLayoutEffect(() => { seen.current = { showPart, height: room.height, middle: room.height * DIAL_CENTER[layout] - (seats.lifts[frontIndex - seats.base] ?? 0) } })
  // WHY: a low window scrolls the page, and the habit in front comes into view when Today opens and after each turn, at the seat where it stops. After a drag it comes when the day stops, with no finger on it. https://www.w3.org/WAI/WCAG22/Understanding/reflow.html
  const [showFront] = useState(() => () => {
    const { showPart: show, height, middle } = seen.current
    if (dial.current && show && height > 0) show(dial.current, middle - DIAL_FRONT_ROOM, middle + DIAL_FRONT_ROOM)
  })
  useAnimatedReaction(() => !turning.value && Math.abs(pos.value - goal.value) < 0.001, (still, before) => { if (still && still !== before) scheduleOnRN(showFront) })
  useEffect(() => { if (!turning.value) requestAnimationFrame(showFront) }, [showFront, showPart, room.height, frontIndex, turning])

  const press = useCallback((id: string) => {
    const now = latest.current
    if (id !== now.habits[now.frontIndex]?.id) { mine.current.clear(); now.onFront(id) }
    else if (now.habitOf(id)?.expanded !== undefined) now.onToggleParts(id)
    else now.onOpen(id)
  }, [])
  const check = useCallback((id: string) => { latest.current.onCheck(id) }, [])
  const home = (index: number) => {
    let at = index
    while (at > span.from && depthOf(at) >= depthOf(index)) at -= 1
    return at - span.from
  }
  return (
    <GestureDetector gesture={drag}>
      <View ref={dial} testID="day-dial" accessibilityRole="list" accessibilityLabel={label} style={[styles.dial, LEAST[layout], width >= WIDE_DESKTOP_BREAKPOINT && { width: '100%', maxWidth: SIZES.dial.wideColumn, alignSelf: 'center' }]}
        onLayout={(event) => { const { width, height } = event.nativeEvent.layout; setRoom((now) => now.width === width && now.height === height ? now : { width, height }) }}>
        {!ready ? <Day /> : null}
        {room.height > 0 ? <>
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.titleProbes}>
            {titles.map(({ habit, key, width, style }) => <TitleProbe key={habit.id + key} habit={habit} width={width} style={style} signature={key} measure={measured} />)}
          </View>
          <View style={[StyleSheet.absoluteFill, !ready && styles.unmeasured]} pointerEvents={ready ? 'box-none' : 'none'} importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!ready}>
            {ready ? <DialRings path={dialRingPath(layout)} groups={groups} from={span.from} seats={seats} pos={pos} layout={layout} height={room.height} edges={edges} color={tokens.fg4} /> : null}
            {shown.map((habit, k) => {
              const index = span.from + k
              return habit ? (
                <DialMoon key={habit.id} habit={habit} index={index} front={index === frontIndex} pos={pos} seats={seats} row={seats.rows[k]!}
                  homeRow={habit.depth ? seats.rows[home(index)] : undefined} fresh={Boolean(habit.depth && armed.value)}
                  place={places[k]!} layout={layout} edges={edges} room={room.width} height={room.height} tokens={tokens}
                  actions={index === frontIndex ? actions?.(habit.id) ?? NO_ACTIONS : NO_ACTIONS} checkLabel={checkLabel(habit.id)} onPress={press} onCheck={check} />
              ) : null
            })}
          </View>
        </> : null}
      </View>
    </GestureDetector>
  )
}

const LEAST = { phone: { minHeight: dialLeast('phone') }, small: { minHeight: dialLeast('small') }, tall: { minHeight: dialLeast('tall') }, wide: { minHeight: dialLeast('wide') } } as const satisfies Record<DialLayout, object>

const styles = StyleSheet.create({
  dial: { flex: 1, minHeight: 0, overflow: 'hidden' },
  titleProbes: { position: 'absolute', opacity: 0 },
  unmeasured: { opacity: 0 },
  rings: { position: 'absolute', left: 0, top: 0, width: RING_WIDTH },
  hub: { position: 'absolute', left: SIZES.dial.hub, width: 1, height: 1 },
  middle: { position: 'absolute', left: 0, width: RING_WIDTH, height: MIDDLE_BAND },
  moon: { position: 'absolute', left: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  group: { justifyContent: 'center' },
  groupBelow: { height: FRONT_ACTIONS_END * 2 },
  open: { width: '100%', minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  seat: { width: 34, height: 34, marginLeft: -16, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  frontSeat: { width: FRONT_SEAT, height: FRONT_SEAT, marginLeft: -FRONT_SEAT / 2, alignItems: 'center', justifyContent: 'center' },
  doneSeat: { opacity: 0.45 },
  partSeat: { width: 21, height: 21, marginLeft: -SIZES.dial.part, borderRadius: SIZES.dial.part, alignItems: 'center', justifyContent: 'center' },
  partDot: { width: SIZES.dial.dot, height: SIZES.dial.dot, borderRadius: SIZES.dial.dot / 2 },
  drawn: { opacity: 0 },
  words: { flex: 1, minWidth: 0 },
  wordsAbove: { flex: 1, minWidth: 0, height: FRONT_WORDS_END * 2, justifyContent: 'flex-end' },
  wordsUp: { minHeight: FRONT_WORDS_END * 2, justifyContent: 'center' },
  aboveActions: { marginBottom: ACTION_SIZE },
  raisedMark: { marginTop: 12, marginBottom: -FRONT_SEAT / 2 },
  partMark: { marginVertical: FRONT_WORDS_END - FRONT_SEAT / 2 },
  reserve: { paddingBottom: SIZES.dial.actionsRoom - ACTION_SIZE },
  partTitle: { ...kitType.row, fontSize: 15, lineHeight: 20 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  factOfPerson: { flexGrow: 1, flexBasis: 28 },
  factWords: { flexShrink: 1 },
  point: { paddingStart: 4 },
  loud: { fontFamily: 'Geist_500Medium' },
  frontMeta: { fontSize: 15, lineHeight: 21 },
  actions: { position: 'absolute', left: SIZES.dial.actionsLeft, bottom: 0, flexDirection: 'row' },
  action: { minWidth: ACTION_SIZE, minHeight: ACTION_SIZE, alignItems: 'center', justifyContent: 'center' },
  actionFace: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
