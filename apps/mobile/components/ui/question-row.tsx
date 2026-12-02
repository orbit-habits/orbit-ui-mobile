import { StyleSheet, View } from 'react-native'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { ChevronRight } from '@/components/ui/icons'
import { Text } from '@/components/ui/text'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

interface QuestionRowProps {
  question: string
  value?: string
  onPress: () => void
}

/** A row that asks a question and shows its current answer. A press opens the step that owns the answer. The question holds one line at its natural width. The answer takes the rest of the line and ends in an ellipsis, or moves under the question when less than 64 is left. */
export function QuestionRow({ question, value, onPress }: Readonly<QuestionRowProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return (
    <MotionPressable focusInset accessibilityRole="button" accessibilityLabel={value ? `${question} ${value}` : question} testID="question-row" onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? tokens.bgHover : tokens.bgField }]}>
      <View style={styles.text}>
        <Text role="body" fit="label">{question}</Text>
        {value ? <View style={styles.value}><Text role="secondary" fit="user" align="end">{value}</Text></View> : null}
      </View>
      <ChevronRight color={tokens.fg3} size={20} />
    </MotionPressable>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 16, paddingVertical: 12 },
  text: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
  value: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 64 },
})
