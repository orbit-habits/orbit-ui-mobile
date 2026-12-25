import { Children, createContext, useContext, useEffect, type ReactNode } from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import type { FactProps } from '@orbit/shared/contracts/kit'
import { usePrefersReducedMotion } from '@/lib/motion'
import { kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { SIZES } from './sizes'
import { useScreen } from './use-screen'

const LINE = kitType.fact.lineHeight

function Rolling({ value, from, color }: Readonly<{ value: string; from: string; color: string }>) {
  const y = useSharedValue(0)
  useEffect(() => { y.value = withTiming(-LINE, { duration: 700, easing: Easing.out(Easing.cubic) }) }, [y])
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))
  return (
    <View style={{ height: LINE, overflow: 'hidden' }} importantForAccessibility="no-hide-descendants">
      <Animated.View style={slide}>
        <Text style={[kitType.fact, { color }]}>{from}</Text>
        <Text style={[kitType.fact, { color }]}>{value}</Text>
      </Animated.View>
    </View>
  )
}

const Crowded = createContext(false)

/** The value rolls up from `from` when it changed since the last visit. A person who asks for less motion sees the value at once. */
export function Fact({ value, label, from }: Readonly<FactProps>) {
  const tokens = usePaperTokens()
  const reduced = usePrefersReducedMotion()
  const crowded = useContext(Crowded)
  const { small } = useScreen()
  const rolls = from !== undefined && from !== value && !reduced
  return (
    <View accessible accessibilityLabel={`${value} ${label}`} style={[styles.fact, value.includes(' ') || label.includes(' ') ? null : styles.oneWord]}>
      {rolls ? <Rolling value={value} from={from} color={tokens.fg1} /> : <Text style={[kitType.fact, { color: tokens.fg1 }]}>{value}</Text>}
      <Text style={[kitType.note, crowded && small ? styles.narrow : null, { color: tokens.fg3 }]}>{label}</Text>
    </View>
  )
}

const LARGE_TEXT = 1.15

/** Two or three numbers with their names, in one line. A person who enlarged the text sees them wrap to more lines. */
export function Facts({ children }: Readonly<{ children: ReactNode }>) {
  const many = Children.count(children) > 2
  const large = useWindowDimensions().fontScale > LARGE_TEXT
  const { small } = useScreen()
  return <Crowded.Provider value={many && !large}><View style={[styles.facts, many ? styles.spread : styles.near, many && small ? styles.close : null, many && large ? styles.wrap : null]}>{children}</View></Crowded.Provider>
}

const styles = StyleSheet.create({
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: SIZES.facts.row },
  spread: { flexWrap: 'nowrap', alignItems: 'stretch', justifyContent: 'space-between', columnGap: SIZES.facts.column },
  close: { columnGap: SIZES.facts.columnSmall },
  wrap: { flexWrap: 'wrap' },
  near: { columnGap: SIZES.facts.two },
  fact: { maxWidth: '100%', flexShrink: 1 },
  narrow: { fontSize: 12 },
  oneWord: { flexShrink: 0 },
})
