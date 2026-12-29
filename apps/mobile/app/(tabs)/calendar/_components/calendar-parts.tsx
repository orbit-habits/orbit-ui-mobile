import { memo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { calendarDayMark, calendarHabitName, type CalendarDayMark } from '@orbit/shared/utils'
import { HabitCheck } from '@/components/kit/habit-check'
import { PressScale } from '@/components/motion/press-scale'
import { usePressValue } from '@/components/motion/press-value'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { Check, X } from '@/components/ui/icons'
import { kitType, type AppTokensV2 } from '@/lib/theme'
import { HabitMark } from '@/components/kit/habit-mark'

/** The name of a day or of a part of a page, in a note of 13 points. */
export function Where({ children }: Readonly<{ children: string }>) {
  const tokens = usePaperTokens()
  return <Text accessibilityRole="header" style={[kitType.note, styles.where, { color: tokens.fg3 }]}>{children}</Text>
}

export function Note({ children }: Readonly<{ children: string }>) {
  const tokens = usePaperTokens()
  return <Text style={[kitType.note, { color: tokens.fg3, marginTop: 4 }]}>{children}</Text>
}

interface HabitLineProps {
  title: string
  emoji?: string | null
  meta: string
  checked: boolean
  statusLabel: string
  onCheck?: (checked: boolean) => void
  bad?: boolean
  loading?: boolean
  disabled?: boolean
  onOpen: () => void
}

/** One habit of one day: its mark, its name and its hour, and the round check when the day can still be logged. */
export function HabitLine({ title, emoji, meta, checked, statusLabel, onCheck, bad = false, loading = false, disabled = false, onOpen }: Readonly<HabitLineProps>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('row')
  return (
    <View ref={anchor} collapsable={false} style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={calendarHabitName(title, meta, statusLabel)} disabled={disabled} onPress={onOpen} style={styles.open}>
        <HabitMark emoji={emoji} title={title} />
        <View style={styles.text}>
          <Text numberOfLines={2} style={[kitType.row, { color: checked && !bad ? tokens.fg3 : tokens.fg1, textDecorationLine: checked && !bad ? 'line-through' : 'none' }]}>{title}</Text>
          {meta ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{meta}</Text> : null}
        </View>
        {onCheck ? null : (
          <View style={[styles.dot, checked ? { backgroundColor: tokens.fg1 } : { borderWidth: 2, borderColor: tokens.trackEmpty }]}>
            {checked ? (bad ? <X size={16} color={tokens.bg} strokeWidth={3} /> : <Check size={16} color={tokens.bg} strokeWidth={3.2} />) : null}
          </View>
        )}
      </Pressable>
      {onCheck ? (
        <HabitCheck checked={checked} small slip={bad} label={title} disabled={disabled || loading} onPress={() => onCheck(!checked)} />
      ) : null}
    </View>
  )
}

/** One event of the calendar of Google: its name at the left and its hour at the right. `note` is a second line, and `dash` is the orange dash of the week line. */
export function EventLine({ title, value, note, dash = false, onOpen }: Readonly<{ title: string; value?: string; note?: string; dash?: boolean; onOpen: () => void }>) {
  const tokens = usePaperTokens()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, note, value].filter(Boolean).join(', ')} onPress={onOpen} style={styles.row}>
      {dash ? <View accessible={false} style={[styles.dash, { backgroundColor: tokens.primarySoft }]} /> : null}
      <View style={styles.text}>
        <Text numberOfLines={2} style={[kitType.row, { color: tokens.fg1 }]}>{title}</Text>
        {note ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{note}</Text> : null}
      </View>
      {value ? <Text style={[kitType.row, styles.value, { color: tokens.fg3 }]}>{value}</Text> : null}
    </Pressable>
  )
}

interface DayPointProps {
  day: number
  date: string
  label: string
  completed: number
  total: number
  today: boolean
  future: boolean
  selected: boolean
  small: boolean
  onSelect: (date: string) => void
}

const RING = 18.5
const RING_LENGTH = 2 * Math.PI * RING

/** The ring of a day: a thin track, and over it the part that is done. */
export function DayRing({ size, mark, tokens }: Readonly<{ size: number; mark: CalendarDayMark; tokens: AppTokensV2 }>) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" style={StyleSheet.absoluteFill}>
      <Circle cx={20} cy={20} r={RING} fill="none" stroke={tokens.statusEmpty} strokeWidth={1.5} />
      {mark.kind === 'none' ? null : <Circle cx={20} cy={20} r={RING} fill="none" stroke={tokens.fg1} strokeWidth={3} strokeLinecap="round" strokeDasharray={`${mark.share * RING_LENGTH} ${RING_LENGTH}`} rotation={-90} origin="20, 20" />}
    </Svg>
  )
}

/** One circle of the month, with the number of the day inside it. The part of the day that is done fills its ring. */
export const DayPoint = memo(function DayPoint({ day, date, label, completed, total, today, future, selected, small, onSelect }: Readonly<DayPointProps>) {
  const tokens = usePaperTokens()
  const press = usePressValue()
  const anchor = useSceneAnchor(today ? 'day-now' : 'day')
  const mark = calendarDayMark({ completed, total, today, future })
  const size = small ? 36 : 40
  const ring = mark.kind === 'part' || mark.kind === 'none' || mark.kind === 'full'
  const color = { now: tokens.fgOnPrimary, full: tokens.fg1, part: tokens.fg1, none: tokens.fg2, quiet: tokens.fg3 }[mark.kind]
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => onSelect(date)} onPressIn={press.onPressIn} onPressOut={press.onPressOut} style={[styles.day, small && styles.daySmall]}>
      <PressScale pressed={press.pressed} disabled={false} style={styles.face}>
        <View ref={today ? undefined : anchor} collapsable={false} style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }, mark.kind === 'now' && { backgroundColor: tokens.primary }]}>
          {ring ? <DayRing size={size} mark={mark} tokens={tokens} /> : null}
          {selected ? <View pointerEvents="none" style={[styles.selected, { width: size + 8, height: size + 8, borderRadius: (size + 8) / 2, borderColor: tokens.fg1 }]} /> : null}
          {today ? <View ref={anchor} collapsable={false} pointerEvents="none" style={styles.seat} /> : null}
          <Text maxFontSizeMultiplier={1.3} style={[styles.number, { color, fontFamily: mark.kind === 'full' || mark.kind === 'now' || selected ? 'Geist_600SemiBold' : 'Geist_500Medium' }]}>{day}</Text>
        </View>
      </PressScale>
    </Pressable>
  )
})

const styles = StyleSheet.create({
  where: { marginTop: 24, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  open: { flex: 1, minWidth: 0, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
  text: { flex: 1, minWidth: 0, gap: 0 },
  dash: { width: 18, height: 4, borderRadius: 2, marginEnd: 12 },
  value: { maxWidth: '40%', textAlign: 'right' },
  dot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  day: { width: '14.2857%', height: 56, alignItems: 'center' },
  daySmall: { height: 50 },
  face: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  circle: { alignItems: 'center', justifyContent: 'center' },
  selected: { position: 'absolute', borderWidth: 2 },
  number: { fontSize: 15, lineHeight: 20, fontVariant: ['tabular-nums'] },
  seat: { position: 'absolute', left: 0, right: 0, top: 0, height: 0 },
})
