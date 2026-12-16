import { FeedbackView, useRowPressFeedback, useSlotPressFeedback, useSurfaceFill, useSurfaceTint } from '@/hooks/use-row-feedback'
import { useState, type ReactNode } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { HabitRowLeading } from '@/components/habits/habit-row-leading'
import { PersonalText } from '@/components/ui/personal-text'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export function HabitBlockRow({ title, emoji, meta, reason, error, label, onOpen, disabled = false, control, expanded, proposed = false }: Readonly<{
  title: string
  emoji?: string | null
  proposed?: boolean
  expanded?: boolean
  meta?: string
  reason?: string
  error?: string
  label?: string
  onOpen?: () => void
  disabled?: boolean
  control?: ReactNode
}>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const feedback = useRowPressFeedback(disabled)
  const slot = useSlotPressFeedback()
  const fill = useSurfaceFill(feedback.state, [slot.state], tokens.bgHover)
  const tint = useSurfaceTint(feedback.state, [slot.state], tokens)
  const [disclosed, setDisclosed] = useState(false)
  const open = onOpen ?? (() => setDisclosed(!disclosed))
  const shownExpanded = onOpen ? expanded : disclosed
  const content = <><HabitRowLeading habitTitle={title} emoji={emoji ?? null} emojiSize={22} wellSize={46} wellRadius={16} tokens={tokens} monogramColor={tokens.fg3} />
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}><PersonalText expanded={shownExpanded} size="base" weight={500} tone={proposed ? 'fg3' : 'fg1'} pressTint={proposed ? tint : undefined}>{title}</PersonalText>
    {error ? <Text accessibilityRole="alert" style={{ fontSize: 12, color: tokens.statusBadText }}>{error}</Text> : null}
    {meta ? <Text style={{ fontSize: 12, lineHeight: 18, color: tokens.fg2 }}>{meta}</Text> : null}
    {reason ? <Text numberOfLines={1} accessibilityLabel={reason} style={{ fontSize: 12, lineHeight: 18, color: tokens.fg2 }}>{reason}</Text> : null}</View></>
  return <View data-slot="list-row-body" testID="habit-block-row" style={{ minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, backgroundColor: tokens.bgCard, padding: 8 }}>
    <FeedbackView pointerEvents="none" accessible={false} testID="habit-block-feedback" style={[StyleSheet.absoluteFill, { borderRadius: 20 }, fill]} />
     <InsetFocusPressable accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled, expanded: shownExpanded }} disabled={disabled} onPress={open} {...feedback.handlers} style={{ minHeight: 48, minWidth: 0, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, overflow: 'hidden', opacity: disabled ? 0.6 : 1 }}>{content}</InsetFocusPressable>
    {control ? <View testID="habit-block-control" {...slot.handlers} style={{ flexShrink: 0, alignItems: 'center' }}>{control}</View> : null}
  </View>
}
