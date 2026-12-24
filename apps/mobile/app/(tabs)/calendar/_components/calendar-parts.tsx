import { Pressable, StyleSheet, Text, View } from 'react-native'
import { calendarDayDot } from '@orbit/shared/utils'
import { HabitCheck } from '@/components/kit/habit-check'
import { PressScale } from '@/components/motion/press-scale'
import { usePressValue } from '@/components/motion/press-value'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { Check, X } from '@/components/ui/icons'
import { kitType } from '@/lib/theme'
import { RowEmoji } from '@/components/kit/row-emoji'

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

/** One habit of one day: its name and its hour, and the round check when the day can still be logged. */
export function HabitLine({ title, emoji, meta, checked, statusLabel, onCheck, bad = false, loading = false, disabled = false, onOpen }: Readonly<HabitLineProps>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('row')
  return (
    <View ref={anchor} collapsable={false} style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${statusLabel}`} disabled={disabled} onPress={onOpen} style={styles.open}>
        {emoji ? <RowEmoji>{emoji}</RowEmoji> : null}
        <View style={styles.text}>
          <Text numberOfLines={2} style={[kitType.row, { color: checked ? tokens.fg3 : tokens.fg1, textDecorationLine: checked ? 'line-through' : 'none' }]}>{title}</Text>
          {meta ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{meta}</Text> : null}
        </View>
      </Pressable>
      {onCheck ? (
        <HabitCheck checked={checked} small label={title} disabled={disabled || loading} onPress={() => onCheck(!checked)} />
      ) : (
        <View accessible accessibilityRole="image" accessibilityLabel={statusLabel} style={[styles.dot, checked ? { backgroundColor: tokens.fg1 } : { borderWidth: 2, borderColor: tokens.fg4 }]}>
          {checked ? (bad ? <X size={16} color={tokens.bg} strokeWidth={3} /> : <Check size={16} color={tokens.bg} strokeWidth={3.2} />) : null}
        </View>
      )}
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
  label: string
  completed: number
  total: number
  today: boolean
  future: boolean
  selected: boolean
  onPress: () => void
}

/** One point of the month. The more of the day is done, the larger it is. */
export function DayPoint({ day, label, completed, total, today, future, selected, onPress }: Readonly<DayPointProps>) {
  const tokens = usePaperTokens()
  const press = usePressValue()
  const anchor = useSceneAnchor(today ? 'day-now' : 'day')
  const dot = calendarDayDot({ completed, total, today, future })
  const paint = dot.kind === 'now' ? { backgroundColor: tokens.primary } : dot.kind === 'done' ? { backgroundColor: tokens.fg1 } : dot.kind === 'none' ? { borderWidth: 1.5, borderColor: tokens.fg4 } : { backgroundColor: tokens.fg4, opacity: 0.6 }
  const size = dot.kind === 'none' ? 9 : dot.size
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress} onPressIn={press.onPressIn} onPressOut={press.onPressOut} style={styles.day}>
      <PressScale pressed={press.pressed} disabled={false} style={styles.face}>
      <View style={styles.pointBox}><View ref={today ? undefined : anchor} collapsable={false} style={[{ width: size, height: size, borderRadius: size / 2 }, paint]}>{today ? <View ref={anchor} collapsable={false} pointerEvents="none" style={styles.seat} /> : null}</View></View>
      <Text style={[styles.dayNumber, { color: today || selected ? tokens.fg1 : tokens.fg3, fontFamily: today || selected ? 'Geist_600SemiBold' : 'Geist_400Regular' }]}>{day}</Text>
      </PressScale>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  where: { marginTop: 24, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  open: { flex: 1, minWidth: 0, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
  text: { flex: 1, minWidth: 0, gap: 0 },
  dash: { width: 18, height: 4, borderRadius: 2, marginEnd: 12 },
  value: { maxWidth: '40%', textAlign: 'right' },
  dot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  day: { width: '14.2857%', height: 56, alignItems: 'center' },
  face: { width: '100%', height: '100%', alignItems: 'center' },
  pointBox: { height: 32, alignItems: 'center', justifyContent: 'center' },
  dayNumber: { fontSize: 12, lineHeight: 18 },
  seat: { position: 'absolute', left: 0, right: 0, top: 0, height: 0 },
})
