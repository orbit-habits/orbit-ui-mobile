import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { usePaperTokens } from '@/components/kit/paper'

interface ReminderPermissionNoticeProps {
  visible: boolean
  onPress: () => void
}

export function ReminderPermissionNotice({ visible, onPress }: Readonly<ReminderPermissionNoticeProps>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const [hovered, setHovered] = useState(false)

  return (
    <View style={visible ? { borderRadius: 12, backgroundColor: tokens.bgWell } : { position: 'absolute' }}>
      <InsetFocusPressable
        accessible={visible}
        focusable={visible}
        accessibilityRole={visible ? 'button' : undefined}
        accessibilityLabel={visible ? t('habits.form.reminderPermissionNeeded') : undefined}
        accessibilityHint={visible ? t('habits.form.reminderSettingsHint') : undefined}
        disabled={!visible}
        onPress={onPress}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={({ pressed }) => [
          {
            minHeight: TOUCH_TARGET_MIN,
            justifyContent: 'center',
            paddingHorizontal: SPACING.s8,
            paddingVertical: SPACING.s8,
            borderRadius: 12,
            overflow: 'hidden',
          },
          (hovered || pressed) && { backgroundColor: tokens.bgHover },
          !visible && { position: 'absolute', width: 1, height: 1, minHeight: 1, paddingHorizontal: SPACING.s0, paddingVertical: SPACING.s0, overflow: 'hidden', backgroundColor: 'transparent' },
        ]}
      >
        <Text accessibilityLiveRegion="polite" style={{ fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 18, color: tokens.fg2 }}>
          {visible ? t('habits.form.reminderPermissionNeeded') : ''}
        </Text>
      </InsetFocusPressable>
    </View>
  )
}
