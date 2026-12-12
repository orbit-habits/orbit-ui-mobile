import { SPACING } from '@orbit/shared/theme'
import { PersonalText } from '@/components/ui/personal-text'
import type { EventRowProps } from '@orbit/shared/contracts/dates'
import { StyleSheet, Text, View } from 'react-native'
import { InsetFocusPressable as Pressable } from '@/components/ui/inset-focus-pressable'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export function EventRow(props: Readonly<EventRowProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const timeLabel = props.time ?? props.allDayLabel
  const accessibleLabel = [timeLabel, props.title, props.source].filter(Boolean).join(', ')
  const content = <>
    <PersonalText size="base" leading="readable" tone="fg1">{props.title}</PersonalText>
    <View style={{ flexDirection: 'row', minWidth: 0, alignItems: 'flex-start', gap: 12 }}>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[styles.support, { color: props.onClick ? tokens.fg2 : tokens.fg3 }]}>{timeLabel}</Text>
        {props.source ? <PersonalText role="meta" leading="readable" tone={props.onClick ? 'fg2' : 'fg3'}>{props.source}</PersonalText> : null}
      </View>
      {props.action}
    </View>
  </>
  return props.onClick ? <Pressable
    accessibilityRole="button" accessibilityLabel={accessibleLabel} onPress={props.onClick}
    testID={props.time ? 'event-row-timed' : 'event-row-all-day'}
    style={({ pressed }) => [styles.row, styles.interactive, pressed ? { backgroundColor: tokens.bgHover } : null]}
  >{content}</Pressable> : <View accessibilityRole={props.action ? undefined : 'image'} accessibilityLabel={props.action ? undefined : accessibleLabel}
    testID={props.time ? 'event-row-timed' : 'event-row-all-day'} style={styles.row}
  >{content}</View>
}

const styles = StyleSheet.create({
  row: { minHeight: 68, minWidth: 0, justifyContent: 'center', gap: 4, paddingVertical: SPACING.s12, borderRadius: 12, overflow: 'hidden' },
  interactive: { paddingHorizontal: SPACING.s16, },
  support: { fontFamily: 'GeistMono_400Regular', fontSize: 12, lineHeight: 16.8, fontVariant: ['tabular-nums'] },
})
