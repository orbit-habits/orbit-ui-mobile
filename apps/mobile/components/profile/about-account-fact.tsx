import { SPACING } from '@orbit/shared/theme'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { usePressColor, usePressValue } from '@/components/motion/press-value'
import { ChevronDown } from '@/components/ui/icons'
import { PersonalText } from '@/components/ui/personal-text'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const AnimatedView = Animated.createAnimatedComponent(View)
const AnimatedText = Animated.createAnimatedComponent(Text)

/**
 * The account row of the About screen. Its press state is a shared value, so a press lights the fill, the label and the
 * chevron with no React render. Hover and focus stay React state, because a pointer or a keyboard sets them.
 */
export function AboutAccountFact({ label, value, labelColor }: Readonly<{ label: string; value: string; labelColor: string }>) {
  const [expanded, setExpanded] = useState(false)
  const [focused, setFocused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const press = usePressValue()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const lit = focused || hovered
  const restColor = lit ? tokens.fg2 : labelColor
  const fillStyle = useAnimatedStyle(() => ({ backgroundColor: lit || press.pressed.value ? tokens.bgHover : 'transparent' }))
  const pressedChevron = useAnimatedStyle(() => ({ opacity: press.pressed.value ? 1 : 0 }))
  const labelTint = usePressColor(press.pressed, restColor, tokens.fg2)
  const turn = expanded ? { transform: [{ rotate: '180deg' }] } : undefined
  return <Pressable
    onPressIn={press.onPressIn} onPressOut={press.onPressOut}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    accessibilityRole="button" accessibilityLabel={`${label} ${value}`} accessibilityState={{ expanded }}
    onPress={() => setExpanded(!expanded)} hitSlop={{ left: 16, right: 16 }}
    testID="about-fact-account" style={[styles.row, styles.accountRow]}>
    <AnimatedView testID="about-account-fill" pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={[styles.accountFill, { outlineWidth: focused ? 2 : 0, outlineColor: tokens.fg1, outlineOffset: -2, outlineStyle: 'solid' }, fillStyle]} />
    <AnimatedText testID="about-fact-account-label" style={[styles.label, { color: restColor }, labelTint]}>{label}</AnimatedText>
    <View style={styles.accountValue}>
      <View style={styles.accountText}><PersonalText expanded={expanded} testID="about-fact-account-value" role="meta" tone="fg2">{value}</PersonalText></View>
      <View testID="about-account-chevron" style={styles.chevron}>
        <ChevronDown size={20} strokeWidth={1.5} color={restColor} accessible={false} style={turn} />
        <AnimatedView testID="about-account-chevron-pressed" pointerEvents="none" style={[StyleSheet.absoluteFill, pressedChevron]}><ChevronDown size={20} strokeWidth={1.5} color={tokens.fg2} accessible={false} style={turn} /></AnimatedView>
      </View>
    </View>
  </Pressable>
}

const styles = StyleSheet.create({
  row: { minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
  accountRow: { minHeight: 48, paddingVertical: SPACING.s8, position: 'relative', alignItems: 'center' },
  accountFill: { position: 'absolute', top: 0, bottom: 0, left: -12, right: -12, borderRadius: 12 },
  accountText: { minWidth: 0, flexShrink: 1 },
  accountValue: { minWidth: 0, maxWidth: '100%', flexShrink: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  chevron: { width: 20, flexShrink: 0 },
  label: { minWidth: 0, flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%', fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 21 },
})
