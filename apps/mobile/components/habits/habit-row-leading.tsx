import { View } from 'react-native'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { RowEmoji } from '@/components/kit/row-emoji'

/** The object of the habit at the margin. A habit with no emoji has no place here, and its name starts first. */
export function HabitRowLeading({ emoji, child }: Readonly<{ emoji: NormalizedHabit['emoji']; child: boolean }>) {
  if (!emoji) return null
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 24, flexShrink: 0 }}>
      <RowEmoji small={child}>{emoji}</RowEmoji>
    </View>
  )
}
