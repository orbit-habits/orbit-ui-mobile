import { useState, type ReactNode } from 'react'
import { View, Text } from 'react-native'
import { PersonalText } from '@/components/ui/personal-text'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { PressScale } from '@/components/motion/press-scale'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { RowEmoji } from '@/components/kit/row-emoji'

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
  const [disclosed, setDisclosed] = useState(false)
  const open = onOpen ?? (() => setDisclosed(!disclosed))
  const shownExpanded = onOpen ? expanded : disclosed
  const content = <>{emoji ? <RowEmoji>{emoji}</RowEmoji> : <Text accessible={false} style={{ width: 24, fontFamily: 'Geist_500Medium', fontSize: 16, textAlign: 'center', color: tokens.fg3 }}>{Array.from(title.trim())[0]?.toLocaleUpperCase() ?? ''}</Text>}
    <View style={{ flex: 1, minWidth: 0, gap: 0 }}><PersonalText expanded={shownExpanded} size="base" weight={500} tone={proposed ? 'fg3' : 'fg1'}>{title}</PersonalText>
    {error ? <Text accessibilityRole="alert" style={{ fontSize: 13, color: tokens.statusBadText }}>{error}</Text> : null}
    {meta ? <Text style={{ fontSize: 13, lineHeight: 18, color: tokens.fg3 }}>{meta}</Text> : null}
    {reason ? <Text numberOfLines={1} accessibilityLabel={reason} style={{ fontSize: 13, lineHeight: 18, color: tokens.fg3 }}>{reason}</Text> : null}</View></>
  return <View data-slot="list-row-body" testID="habit-block-row" style={{ minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
     <InsetFocusPressable accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled, expanded: shownExpanded }} disabled={disabled} onPress={open} style={{ minHeight: 48, minWidth: 0, flex: 1, borderRadius: 12, overflow: 'hidden', opacity: disabled ? 0.6 : 1 }}>
      {({ press }) => <PressScale pressed={press} disabled={disabled} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}>{content}</PressScale>}
    </InsetFocusPressable>
    {control ? <View testID="habit-block-control" style={{ flexShrink: 0, alignItems: 'center' }}>{control}</View> : null}
  </View>
}
