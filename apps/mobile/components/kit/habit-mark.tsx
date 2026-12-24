import { StyleSheet, Text, View, type TextStyle } from 'react-native'
import type { HabitMarkProps } from '@orbit/shared/contracts/kit'
import { neutralColors } from '@orbit/shared/theme'
import { habitInitial } from '@orbit/shared/utils'
import { kitType } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

type HabitMarkSize = 'row' | 'small' | 'ring' | 'wheel' | 'moon' | 'front'

// WHY: the text box of an emoji in a row is wider than its place of 24, because Android cuts a glyph at the edge of its text box. https://reactnative.dev/docs/text-style-props
const ROW_BOX = { width: 32, marginHorizontal: -4, flexShrink: 0, lineHeight: 24, textAlign: 'center' } as const
const MARKS: Readonly<Record<HabitMarkSize, { emoji: TextStyle; circle: number; letter: number; side: number }>> = {
  row: { emoji: { ...ROW_BOX, fontSize: 20 }, circle: 24, letter: 13, side: 0 },
  small: { emoji: { ...ROW_BOX, fontSize: 16 }, circle: 20, letter: 12, side: 2 },
  ring: { emoji: kitType.objectEmoji, circle: 72, letter: 32, side: 0 },
  wheel: { emoji: { fontSize: 22, lineHeight: 28 }, circle: 34, letter: 16, side: 0 },
  moon: { emoji: kitType.emoji, circle: 34, letter: 16, side: 0 },
  front: { emoji: kitType.frontEmoji, circle: 64, letter: 32, side: 0 },
}

function LetterMark({ title, size }: Readonly<{ title: string; size: HabitMarkSize }>) {
  const ink = neutralColors[useAppTheme().currentTheme]
  const { circle, letter, side } = MARKS[size]
  const initial = habitInitial(title)
  return (
    <View testID="habit-letter" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.circle, { width: circle, height: circle, borderRadius: circle / 2, marginHorizontal: side, backgroundColor: ink.bgElev2 }]}>
      {initial
        ? <Text accessible={false} maxFontSizeMultiplier={1} style={[styles.letter, { fontSize: letter, lineHeight: Math.round(letter * 1.25), color: ink.fg1 }]}>{initial}</Text>
        : <View style={[styles.point, { backgroundColor: ink.fg3 }]} />}
    </View>
  )
}

/** The mark of a habit on every screen: its emoji, or the first letter of its name in a quiet circle. A name with no letter shows a small point in the circle. */
export function HabitMark({ emoji, title, size = 'row' }: Readonly<HabitMarkProps & { size?: HabitMarkSize }>) {
  if (!emoji) return <LetterMark title={title} size={size} />
  return <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" maxFontSizeMultiplier={1} style={MARKS[size].emoji}>{emoji}</Text>
}

const styles = StyleSheet.create({
  circle: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  letter: { fontFamily: 'Geist_500Medium', textAlign: 'center', includeFontPadding: false },
  point: { width: 4, height: 4, borderRadius: 2 },
})
