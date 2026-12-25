import { useState } from 'react'
import { StyleSheet, Text, View, type AccessibilityActionEvent, type GestureResponderEvent } from 'react-native'
import type { HourRulerProps } from '@orbit/shared/contracts/kit'
import { clockValue, hourMark, minutesAtRuler, minutesOfClock, rulerPart, visibleHourMarks } from '@orbit/shared/utils'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'

const HALF_HOUR = 30
const LAST = 24 * 60 - HALF_HOUR
const HOURS = Array.from({ length: 25 }, (_, hour) => hour)
const LABEL = 88

const percent = (part: number): `${number}%` => `${Math.round(part * 1000) / 10}%`

export function HourRuler({ value, label, uses12HourClock, formatTime, onChange }: Readonly<HourRulerProps>) {
  const tokens = usePaperTokens()
  const [width, setWidth] = useState(0)
  const ruler = useSceneAnchor('ruler')
  const now = useSceneAnchor('ruler-now')
  const minutes = minutesOfClock(value)
  const change = (next: number) => {
    const rounded = clockValue(Math.max(0, Math.min(LAST, next)))
    if (rounded !== value) onChange(rounded)
  }
  const follow = (event: GestureResponderEvent) => { if (width > 0) change(minutesAtRuler((event.nativeEvent.locationX - SIZES.ruler.side) / width)) }
  const step = (event: AccessibilityActionEvent) => change(minutes + (event.nativeEvent.actionName === 'increment' ? HALF_HOUR : -HALF_HOUR))
  return (
    <View
      ref={ruler}
      collapsable={false}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: formatTime(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={step}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={follow}
      onResponderMove={follow}
      style={styles.ruler}
    >
      <View pointerEvents="none" style={styles.line} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        <View style={styles.ticks}>{HOURS.map((hour) => <View key={hour} style={[styles.tick, { backgroundColor: hour % 6 ? tokens.trackEmpty : tokens.fg1 }, hour % 6 ? null : styles.six]} />)}</View>
        {visibleHourMarks(minutes, uses12HourClock).map((hour) => <View key={hour} style={[styles.place, { left: percent(hour / 24) }]}><Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.note, styles.mark, { color: tokens.fg3 }]}>{hourMark(hour, uses12HourClock)}</Text></View>)}
        <View ref={now} collapsable={false} style={[styles.now, { left: percent(rulerPart(minutes)), backgroundColor: tokens.primary }]} />
        <View style={[styles.place, { left: percent(rulerPart(minutes)) }]}><Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.value, styles.hour, { color: tokens.fg1 }]}>{formatTime(value)}</Text></View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  ruler: { marginTop: SIZES.ruler.top - SIZES.ruler.reach, paddingTop: SIZES.ruler.reach, paddingHorizontal: SIZES.ruler.side },
  line: { height: SIZES.ruler.height },
  ticks: { flexDirection: 'row', justifyContent: 'space-between', height: 12 },
  tick: { width: 2, height: 7, borderRadius: 1 },
  six: { height: 12 },
  place: { position: 'absolute', top: SIZES.ruler.marks, width: LABEL, marginLeft: -LABEL / 2, alignItems: 'center' },
  mark: { fontSize: 12 },
  hour: { fontFamily: 'Geist_600SemiBold', fontVariant: ['tabular-nums'] },
  now: { position: 'absolute', top: SIZES.ruler.thumbTop, width: SIZES.ruler.thumbHalf * 2, height: 20, marginLeft: -SIZES.ruler.thumbHalf, borderRadius: 8 },
})
