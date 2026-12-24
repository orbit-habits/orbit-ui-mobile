import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { HabitCheck } from '@/components/kit/habit-check'
import { usePaperTokens } from '@/components/kit/paper'
import { RowEmoji } from '@/components/kit/row-emoji'

/** One sub-habit on the page of its parent: the emoji, the name and the round check. A tap on the name opens the sub-habit. */
export function HabitKidRow({ habit, done, disabled, meta, onOpen, onToggle }: Readonly<{ habit: NormalizedHabit; done: boolean; disabled: boolean; meta: string; onOpen: () => void; onToggle: () => void }>) {
  const tokens = usePaperTokens()
  return (
    <View testID="detail-child-row" style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={habit.title} onPress={onOpen} style={styles.open}>
        {habit.emoji ? <RowEmoji>{habit.emoji}</RowEmoji> : null}
        <View style={styles.text}>
          <Text numberOfLines={2} style={[styles.title, { color: done ? tokens.fg3 : tokens.fg1, textDecorationLine: done ? 'line-through' : 'none' }]}>{habit.title}</Text>
          {meta ? <Text style={[styles.meta, { color: tokens.fg3 }]}>{meta}</Text> : null}
        </View>
      </Pressable>
      <HabitCheck checked={done} label={habit.title} disabled={disabled} onPress={onToggle} />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: 8 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: 12 },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 22 },
  meta: { fontFamily: 'Geist_400Regular', fontSize: 13, lineHeight: 18 },
})
