import { SPACING } from '@orbit/shared/theme'
import { Skeleton } from '@/components/ui/skeleton'
import { PersonalText } from '@/components/ui/personal-text'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { ChevronDown } from '@/components/ui/icons'
import { createTokensV2, radius } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export function SupportReplyEmail({ email }: Readonly<{ email: string }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const [expanded, setExpanded] = useState(false)
  const [hovered, setHovered] = useState(false)

  return (
    <View style={styles.field}>
      <InsetFocusPressable
        accessibilityRole="button"
        accessibilityLabel={`${t('profile.support.email')} ${email}`.trim()}
        accessibilityHint={`${email} ${t('profile.support.emailLockedReason')}`.trim()}
        accessibilityState={{ expanded, disabled: !email }}
        disabled={!email}
        onPress={() => setExpanded(!expanded)}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={({ pressed }) => [styles.control, { backgroundColor: pressed || hovered ? tokens.bgHoverOpaque : 'transparent' }]}
      >
        <View style={styles.heading}>
          <Text style={[styles.label, { color: tokens.fg2 }]}>{t('profile.support.email')}</Text>
          {email ? <ChevronDown size={20} strokeWidth={1.5} color={tokens.fg2} accessible={false} style={expanded ? { transform: [{ rotate: '180deg' }] } : undefined} /> : null}
        </View>
        {email ? <PersonalText expanded={expanded} role="body">{email}</PersonalText> : <View style={styles.waiting}><Skeleton variant="fill" grouped /></View>}
      </InsetFocusPressable>
      <Text style={[styles.hint, { color: tokens.fg3 }]}>{t('profile.support.emailLockedReason')}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  field: { gap: 8, minWidth: 0 },
  control: { minHeight: 48, alignSelf: 'stretch', marginHorizontal: -SPACING.s16, paddingHorizontal: SPACING.s16, paddingVertical: SPACING.s12, gap: 8, borderRadius: radius.md, overflow: 'hidden' },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 21, flexShrink: 1 },
  waiting: { width: 192, maxWidth: '100%', height: 24, borderRadius: radius.md, overflow: 'hidden' },
  hint: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 21 },
})
