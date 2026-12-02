import { Text, View, type TextStyle } from 'react-native'
import Animated, { type AnimatedStyle } from 'react-native-reanimated'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { habitInitial } from '@orbit/shared/utils'
import { createTokensV2 } from '@/lib/theme'
import { styles } from './habit-row-styles'

const AnimatedText = Animated.createAnimatedComponent(Text)

interface HabitRowLeadingProps {
  habitTitle: string
  emoji: NormalizedHabit['emoji']
  emojiSize: number
  wellSize: number
  wellRadius: number
  monogramColor: string
  monogramStyle?: AnimatedStyle<TextStyle>
  tokens: ReturnType<typeof createTokensV2>
}

export function HabitRowLeading({
  habitTitle,
  emoji,
  emojiSize,
  wellSize,
  wellRadius,
  tokens,
  monogramColor,
  monogramStyle,
}: Readonly<HabitRowLeadingProps>) {
  return (
    <View style={{ width: 48, flexShrink: 0 }}>
      <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.emojiWell,
            {
              width: wellSize,
              height: wellSize,
              borderRadius: wellRadius,
              backgroundColor: tokens.bgWell,
            },
          ]}
        >
          {emoji ? (
            <Text style={{ fontSize: emojiSize, lineHeight: emojiSize + 2 }}>{emoji}</Text>
          ) : (
            <AnimatedText
              style={[{
                fontSize: emojiSize === 16 ? 12 : 17,
                lineHeight: emojiSize + 2,
                color: monogramColor,
                fontFamily: 'Geist_500Medium',
              }, monogramStyle]}
            >
              {habitInitial(habitTitle)}
            </AnimatedText>
          )}
      </View>
    </View>
  )
}
