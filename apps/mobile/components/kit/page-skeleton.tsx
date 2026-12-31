import { useLayoutEffect, type ReactNode } from 'react'
import { markFirstPageShown } from '@/lib/first-page'
import { StyleSheet, Text, View, type ViewStyle } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { PageSkeletonProps, PageSkeletonShape, SceneSpec } from '@orbit/shared/contracts/kit'
import { SHELL_CONTENT_MAX_WIDTH, WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { DIAL_CENTER, dialLift, dialPlaces, dialSpan } from '@orbit/shared/utils'
import { Bone } from '@/components/ui/bone'
import { kitType } from '@/lib/theme'
import { LongWait } from './long-wait'
import { PaperScope, usePaperTokens } from './paper'
import { SceneSlot, SceneStage, useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'
import { TopBar } from './top-bar'
import { TopInset, useTopInset } from './top-inset'
import { useScreen } from './use-screen'

const DAY = [false, false, false, false, false, false, false]
const DAY_FRONT = 3
const DAY_SHOWN = 1
const DAY_SCENE: SceneSpec = { act: 'dial', front: DAY_FRONT, objects: DAY.map(() => null) }
const WEEKS = 5
const SUN_RAYS = 36

type Size = ViewStyle['width']

function Shape({ line, width, height, round = false, style }: Readonly<{ line: number; width: Size; height: number; round?: boolean; style?: ViewStyle }>) {
  return <Bone tokens={usePaperTokens()} line={line} style={[{ width, height }, round ? { borderRadius: height / 2 } : null, style]} />
}

function Top({ shape, top }: Readonly<{ shape: PageSkeletonShape; top: ReactNode }>) {
  const router = useRouter()
  const { t } = useTranslation()
  if (top !== undefined) return <>{top}</>
  return shape === 'habit' ? <TopBar onBack={() => router.back()} backLabel={t('common.back')} /> : <TopBar />
}

const DIAL_SHARE = 0.62

/** The moons of the day while they wait. The dial draws them before it knows its own size, at the places that they get after. */
export function Day() {
  const { small, width, height } = useScreen()
  const layout = width >= 600 && width < 1024 && height >= 960 ? 'tall' : small ? 'small' : 'phone'
  const places = dialPlaces(() => 0, DAY_FRONT, layout, dialSpan(DAY.length, DAY_FRONT))
  const lift = dialLift(places, layout, undefined, DAY_FRONT, 0, height * DIAL_SHARE)
  const hub = useSceneAnchor('hub')
  return (
    <View style={[styles.page, width >= WIDE_DESKTOP_BREAKPOINT && { width: '100%', maxWidth: SIZES.dial.wideColumn, alignSelf: 'center' }]}>
    <View testID="waiting-moons" style={[styles.moons, { top: `${DIAL_CENTER[layout] * 100}%` }]}>
      <View ref={hub} collapsable={false} style={[styles.hub, { top: -lift }]} />
      {places.map((place, index) => {
        const front = index === DAY_FRONT
        const line = 1 + Math.abs(index - DAY_FRONT) * 2
        const seat = front ? 56 : 30
        return place.hidden || index < DAY_SHOWN ? null : (
          <View key={index} style={[styles.moon, { left: place.x - seat / 2, top: place.y - lift - 32 }]}>
            <Shape line={line} width={seat} height={seat} round />
            <View style={styles.words}><Shape line={line} width={front ? 168 : 124} height={front ? 22 : 14} style={styles.fits} /><Shape line={line + 1} width={front ? 72 : 48} height={11} /></View>
            <Shape line={line} width={front ? 46 : 24} height={front ? 46 : 24} round />
          </View>
        )
      })}
    </View>
    </View>
  )
}

function Rows({ from, rows, icon = true, end = 24 }: Readonly<{ from: number; rows: number; icon?: boolean; end?: number }>) {
  return Array.from({ length: rows }, (_, index) => (
    <View key={index} style={styles.row}>
      {icon ? <Shape line={from + index} width={22} height={22} round /> : null}
      <View style={styles.words}><Shape line={from + index} width={`${62 - (index % 3) * 12}%`} height={14} /></View>
      <Shape line={from + index} width={end} height={end === 24 ? 24 : 14} round={end === 24} />
    </View>
  ))
}

interface Named { named?: boolean }

function Month({ weekdays, named = false }: Readonly<Named & { weekdays?: readonly string[] }>) {
  const { width, left, right } = useScreen()
  const tokens = usePaperTokens()
  const cell = (width - left - right) / 7
  return <>
    {named ? null : <Shape line={1} width={150} height={26} />}
    {weekdays ? <View style={styles.names}>{weekdays.map((letter, index) => <Text key={`${letter}-${index}`} accessible={false} style={[kitType.note, styles.name, { width: cell, color: tokens.fg3 }]}>{letter}</Text>)}</View> : null}
    <View style={styles.month}>
      {Array.from({ length: WEEKS * 7 }, (_, day) => <View key={day} style={[styles.day, { width: cell }]}><Shape line={2 + Math.floor(day / 7)} width={12 + ((day * 5) % 13)} height={12 + ((day * 5) % 13)} round /></View>)}
    </View>
    <Rows from={7} rows={2} />
  </>
}

function Sun() {
  const { small } = useScreen()
  const size = small ? 226 : 260
  return <>
    <View style={[styles.sun, { width: size, height: size }]}>
      {Array.from({ length: SUN_RAYS }, (_, ray) => {
        const turn = (ray / SUN_RAYS) * Math.PI * 2 - Math.PI / 2
        const reach = size / 2 - 14
        return <Shape key={ray} line={1 + (ray % 6)} width={6} height={28} style={{ position: 'absolute', left: size / 2 - 3, top: size / 2 - 14, transform: [{ translateX: Math.cos(turn) * reach }, { translateY: Math.sin(turn) * reach }, { rotate: `${turn + Math.PI / 2}rad` }] }} />
      })}
    </View>
    <Facts line={8} />
  </>
}

function Facts({ line }: Readonly<{ line: number }>) {
  return <View style={styles.facts}>{[56, 40, 64].map((width) => <View key={width} style={styles.fact}><Shape line={line} width={width} height={22} /><Shape line={line + 1} width={70} height={11} /></View>)}</View>
}

function Lines({ from, widths, height = 26 }: Readonly<{ from: number; widths: readonly `${number}%`[]; height?: number }>) {
  return <View style={styles.lines}>{widths.map((width, index) => <Shape key={index} line={from + index} width={width} height={height} />)}</View>
}

function Habit() {
  const { small } = useScreen()
  return <>
    <View style={styles.air} />
    <View style={styles.center}><Shape line={0} width={small ? 150 : 200} height={small ? 150 : 200} round /></View>
    <Lines from={2} widths={['86%', '64%']} />
    <Facts line={5} />
    <Rows from={7} rows={2} icon={false} end={48} />
  </>
}

function Talk() {
  return <View style={styles.talk}>
    <Lines from={1} widths={['58%']} height={22} />
    <Lines from={3} widths={['92%', '84%', '46%']} height={14} />
    <Lines from={7} widths={['44%']} height={22} />
    <Lines from={9} widths={['88%', '60%']} height={14} />
  </View>
}

function Words() {
  return <><View style={styles.air} /><Lines from={2} widths={['90%', '78%', '40%']} /></>
}

function WordsDesk() {
  const { left, right } = useScreen()
  const tokens = usePaperTokens()
  return <View style={[styles.desk, { paddingLeft: left, paddingRight: right, backgroundColor: tokens.bg }]}><Shape line={6} width={120} height={12} /><View style={styles.answers}>{[74, 96, 60, 88].map((width) => <Shape key={width} line={7} width={width} height={18} />)}</View><Shape line={8} width={132} height={48} round /></View>
}

function FlowDesk() {
  const { left, right } = useScreen()
  const tokens = usePaperTokens()
  return <View style={[styles.desk, { paddingLeft: left, paddingRight: right, backgroundColor: tokens.bg }]}><Shape line={4} width="58%" height={12} /><View style={styles.fieldRow}><Shape line={5} width="72%" height={20} /></View><View style={styles.fieldRow}>{[64, 44, 52, 48].map((width, index) => <Shape key={width} line={6 + index} width={width} height={14} />)}</View><Shape line={9} width={132} height={48} round /></View>
}

function Flow() {
  const { small } = useScreen()
  return <>
    <View style={[styles.air, styles.orbit]}><Shape line={0} width={small ? 96 : 132} height={small ? 96 : 132} round /></View>
    <Lines from={1} widths={['66%', '88%']} height={30} />
  </>
}

function Plans() {
  return <>
    <View style={styles.air} />
    <Lines from={1} widths={['72%', '54%']} />
    <View style={styles.answers}><Shape line={4} width="46%" height={76} /><Shape line={4} width="46%" height={76} /></View>
    <Rows from={5} rows={4} end={0} />
  </>
}

function Ends({ line }: Readonly<{ line: number }>) {
  return <View style={styles.ends}><Shape line={line} width={64} height={12} /><Shape line={line} width={72} height={12} /></View>
}

function Goals() {
  return <>
    <View style={styles.pills}>{[78, 76, 114].map((width, index) => <Shape key={width} line={1 + index} width={width} height={44} round />)}</View>
    {(['48%', '36%', '56%'] as const).map((width, index) => <View key={width} style={styles.lane}><Shape line={3 + index} width={width} height={20} /><Shape line={3 + index} width="100%" height={4} /><Ends line={4 + index} /></View>)}
  </>
}

function Medals() {
  return <>
    <Lines from={1} widths={['44%', '58%']} />
    <View style={styles.lane}><Shape line={3} width="100%" height={4} /><Ends line={4} /></View>
    <View style={styles.medals}>{Array.from({ length: 4 }, (_, index) => <View key={index} style={styles.medal}><Shape line={5 + index} width={52} height={52} round /><Shape line={5 + index} width={84} height={12} /></View>)}</View>
  </>
}

function Streak() {
  return <>
    <Shape line={1} width={72} height={84} />
    <Lines from={2} widths={['44%']} height={24} />
    <View style={[styles.ends, styles.lane]}>{Array.from({ length: 14 }, (_, index) => <Shape key={index} line={3 + Math.floor(index / 4)} width={14} height={14} round />)}</View>
    <Facts line={7} />
    <Rows from={9} rows={2} icon={false} end={52} />
  </>
}

function SentenceLines() {
  return <View style={styles.sentence}><Lines from={1} widths={['92%', '84%', '96%', '78%', '48%']} height={20} /></View>
}

function Hours({ named = false }: Readonly<Named>) {
  return <>{named ? null : <Shape line={1} width={150} height={26} />}{Array.from({ length: 7 }, (_, index) => <View key={index} style={styles.hour}><Shape line={2 + index} width={44} height={12} /><Shape line={2 + index} width={`${58 - (index % 3) * 12}%`} height={14} /></View>)}</>
}

function Week({ named = false }: Readonly<Named>) {
  return <>{named ? null : <Shape line={1} width={150} height={26} />}{Array.from({ length: 7 }, (_, index) => <View key={index} style={styles.string}><Shape line={2 + index} width={34} height={28} /><Shape line={2 + index} width="82%" height={2} /></View>)}</>
}

function Range({ named = false }: Readonly<Named>) {
  const { width, left, right } = useScreen()
  const cell = (width - left - right) / 7
  return <>{named ? null : <Shape line={1} width={150} height={26} />}<View style={styles.snake}>{Array.from({ length: 14 }, (_, index) => <View key={index} style={[styles.snakeDay, { width: cell }]}><Shape line={2 + index} width={24} height={24} round /></View>)}</View></>
}

const PERIODS = { week: Week, range: Range, hours: Hours } as const

/** One period of the calendar while its data waits, under the real name of the period. */
export function PeriodLoading({ shape, label, weekdays }: Readonly<{ shape: 'month' | keyof typeof PERIODS; label: string; weekdays: readonly string[] }>) {
  const Period = shape === 'month' ? null : PERIODS[shape]
  return (
    <View>
      <View testID={`page-skeleton-${shape}`} accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }}>{Period ? <Period named /> : <Month weekdays={weekdays} named />}</View>
      <LongWait left={0} right={0} inline />
    </View>
  )
}

/** The room of Orbit above the list of Today and of a selection, in the same height as the ready page. */
export function pickSkyHeight(screenHeight: number) {
  return Math.min(220, Math.max(120, screenHeight * 0.22))
}

const PICK_SCENE: SceneSpec = { act: 'guide', options: { target: 'sky', size: 1.6 } }

function PickSky() {
  const anchor = useSceneAnchor('sky')
  const { height } = useScreen()
  return <View ref={anchor} collapsable={false} pointerEvents="none" style={{ height: pickSkyHeight(height) }} />
}

function pageOf(shape: PageSkeletonShape, rows: number | undefined, weekdays: readonly string[] | undefined): ReactNode {
  switch (shape) {
    case 'list': return <Rows from={1} rows={rows ?? 7} />
    case 'pick': return <><PickSky /><Rows from={1} rows={rows ?? 6} /></>
    case 'month': return <Month weekdays={weekdays} />
    case 'sun': return <Sun />
    case 'habit': return <Habit />
    case 'settings': return <Rows from={1} rows={rows ?? 8} icon={false} end={52} />
    case 'talk': return <Talk />
    case 'words': return <Words />
    case 'flow': return <Flow />
    case 'plans': return <Plans />
    case 'sentence': return <SentenceLines />
    case 'goals': return <Goals />
    case 'medals': return <Medals />
    case 'streak': return <Streak />
    case 'hours': return <Hours />
    case 'week': return <Week />
    case 'range': return <Range />
    default: return null
  }
}

function waitingScene(shape: PageSkeletonShape, scene: SceneSpec | null | undefined): SceneSpec | undefined {
  if (scene !== undefined) return scene ?? undefined
  if (shape === 'pick') return PICK_SCENE
  return shape === 'day' ? DAY_SCENE : undefined
}

export function PageSkeleton({ shape, label, rows, top, weekdays, scene }: Readonly<PageSkeletonProps>) {
  const { left, right, width } = useScreen()
  const paddingTop = useTopInset()
  const column = width >= WIDE_DESKTOP_BREAKPOINT && shape !== 'flow' && shape !== 'words'
  useLayoutEffect(markFirstPageShown, [])
  return (
    <SceneStage>
    <TopInset taken>
    <View testID={`page-skeleton-${shape}`} accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }} style={[styles.page, { paddingTop }]}>
      <View style={[styles.page, column && { width: '100%', maxWidth: SHELL_CONTENT_MAX_WIDTH, alignSelf: 'center' }]}>
        <Top shape={shape} top={top} />
        {shape === 'day' ? <Day /> : <View style={[styles.page, styles.body, { paddingLeft: left, paddingRight: right }]}>{pageOf(shape, rows, weekdays)}</View>}
      </View>
      {shape === 'words' ? <PaperScope tone="flip"><WordsDesk /></PaperScope> : null}
      {shape === 'flow' ? <PaperScope tone="flip"><FlowDesk /></PaperScope> : null}
      <SceneSlot scene={waitingScene(shape, scene)} />
    </View>
    {shape === 'flow' ? null : <LongWait left={left} right={right} />}
    </TopInset>
    </SceneStage>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, overflow: 'hidden' },
  body: { paddingTop: SIZES.scroll.top },
  moons: { position: 'absolute', left: 0, right: 0, height: 0 },
  hub: { position: 'absolute', left: SIZES.dial.hub, width: 1, height: 1 },
  fits: { maxWidth: '100%' },
  moon: { position: 'absolute', right: SIZES.dial.right, height: 64, flexDirection: 'row', alignItems: 'center', gap: SIZES.dial.gap, paddingRight: 12 },
  words: { flex: 1, gap: 8 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: SIZES.desk.gap },
  month: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  names: { flexDirection: 'row', marginTop: 8 },
  name: { height: 26, textAlign: 'center' },
  day: { height: 56, alignItems: 'center', justifyContent: 'center' },
  sun: { alignSelf: 'center' },
  facts: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 24 },
  fact: { gap: 8 },
  lines: { gap: 16, marginVertical: 8 },
  center: { alignItems: 'center', marginBottom: 24 },
  talk: { gap: 24 },
  air: { flex: 1 },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  lane: { gap: 12, paddingVertical: 24 },
  medals: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 24 },
  medal: { width: '50%', alignItems: 'center', gap: 12, paddingBottom: 32 },
  sentence: { flex: 1, justifyContent: 'flex-end', paddingBottom: 96 },
  hour: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 48 },
  string: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 16 },
  snake: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 48, rowGap: 64 },
  snakeDay: { alignItems: 'center' },
  fieldRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 24 },
  orbit: { justifyContent: 'center', alignItems: 'center' },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 24 },
  desk: { gap: 24, paddingTop: 24, paddingBottom: 48, borderTopLeftRadius: 30, borderTopRightRadius: 30, marginTop: 16 },
})
