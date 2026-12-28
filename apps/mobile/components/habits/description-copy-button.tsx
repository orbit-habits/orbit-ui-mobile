import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useTranslation } from 'react-i18next'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { CopyStateIcon } from '@/components/ui/copy-state-icon'
import { useAppTheme } from '@/lib/use-app-theme'
import { captureError } from '@/lib/sentry'
import { createTokensV2 } from '@/lib/theme'
import { useAccountGeneration } from '@/hooks/use-session-reset'

export function DescriptionCopyButton({ description }: Readonly<{ description: string }>) {
  const accountGeneration = useAccountGeneration()
  return <DescriptionCopyAction key={`${accountGeneration}:${description}`} description={description} />
}

function DescriptionCopyAction({ description }: Readonly<{ description: string }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const [hovered, setHovered] = useState(false)
  const [status, setStatus] = useState<'idle' | 'pending' | 'copied' | 'error'>('idle')
  const disabled = !description.trim() || status === 'pending'

  async function copyDescription() {
    if (disabled) return
    setStatus('pending')
    try {
      await Clipboard.setStringAsync(description)
      const copiedDescription = await Clipboard.getStringAsync()
      setStatus(copiedDescription === description ? 'copied' : 'error')
    } catch (error) {
      captureError(error)
      setStatus('error')
    }
  }

  return (
    <View style={styles.copyRow}>
      <MotionPressable
        focusInset
        accessibilityRole="button"
        accessibilityLabel={t('habits.detail.copyDescription')}
        accessibilityState={{ disabled, busy: status === 'pending' }}
        disabled={disabled}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        onPress={() => { void copyDescription() }}
        style={({ pressed }) => [styles.copyButton, { opacity: disabled ? 0.4 : 1, backgroundColor: (pressed || hovered) && !disabled ? tokens.bgElevHover : tokens.bgElev }]}
      >
        <CopyStateIcon copied={status === 'copied'} color={tokens.fg2} strokeWidth={1.5} />
      </MotionPressable>
      <Text accessibilityLiveRegion="polite" style={status === 'error' ? [styles.feedback, { color: tokens.statusBadText }] : styles.announcement}>{status === 'error' ? t('habits.detail.copyFailed') : status === 'copied' ? t('habits.detail.descriptionCopied') : ''}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  copyRow: { flexShrink: 1, minWidth: 0, flexDirection: 'row-reverse', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
  copyButton: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, borderRadius: 999, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  feedback: { maxWidth: '100%', fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  announcement: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', color: 'transparent' },
})
