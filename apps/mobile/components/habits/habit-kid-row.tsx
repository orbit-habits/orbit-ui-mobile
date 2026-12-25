import { useTranslation } from 'react-i18next'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { getHabitCheckLabelKeys } from '@orbit/shared/utils'
import { HabitCheck } from '@/components/kit/habit-check'
import { usePaperTokens } from '@/components/kit/paper'
import { HabitMark } from '@/components/kit/habit-mark'

/** One sub-habit on the page of its parent: the mark, the name and the round check. A tap on the name opens the sub-habit. */
export function HabitKidRow({ habit, done, disabled, meta, onOpen, onToggle }: Readonly<{ habit: NormalizedHabit; done: boolean; disabled: boolean; meta: string; onOpen: () => void; onToggle: () => void }>) {
  const tokens = usePaperTokens()
  const { t } = useTranslation()
  const struck = done && !habit.isBadHabit
  const label = `${t(getHabitCheckLabelKeys(habit.isBadHabit, done ? 'done' : 'empty', done).actionKey)}: ${habit.title}`
  return (
    <View testID="detail-child-row" style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={habit.title} onPress={onOpen} style={styles.open}>
        <HabitMark emoji={habit.emoji} title={habit.title} />
        <View style={styles.text}>
          <Text numberOfLines={2} style={[styles.title, { color: struck ? tokens.fg3 : tokens.fg1, textDecorationLine: struck ? 'line-through' : 'none' }]}>{habit.title}</Text>
          {meta ? <Text style={[styles.meta, { color: tokens.fg3 }]}>{meta}</Text> : null}
        </View>
      </Pressable>
      <HabitCheck checked={done} slip={habit.isBadHabit} label={label} disabled={disabled} onPress={onToggle} />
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
