import { useRouter } from 'expo-router'
import { getStoreName } from '@orbit/shared/utils/store-name'
import { Platform, Pressable, Text, View } from 'react-native'
import { SkeletonFace } from '@/components/ui/skeleton'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { styles } from './styles'
import type { Tokens, UpgradeTextFn } from './types'

export function RestoreAction({ disabled, isRestoring, onRestore, t, tokens }: Readonly<{
  disabled: boolean
  isRestoring: boolean
  onRestore: () => void
  t: UpgradeTextFn
  tokens: Tokens
}>) {
  return (
    <MotionPressable
      accessibilityRole="button"
      onPress={isRestoring ? undefined : onRestore}
      disabled={disabled && !isRestoring}
      accessibilityState={{ disabled: disabled || isRestoring, busy: isRestoring }}
      hitSlop={{ top: 6, bottom: 6 }}
      style={[
        styles.restoreAction,
        { flexDirection: 'row', alignItems: 'center', gap: 8 },
        disabled && !isRestoring ? styles.disabledAction : null,
      ]}
    >
      {isRestoring ? <SkeletonFace /> : null}
      <Text style={[styles.restoreLink, { color: tokens.fg3 }]}>{t('upgrade.restorePurchase')}</Text>
    </MotionPressable>
  )
}

export function StayFreeLink({ disabled, onStayFree, t, tokens }: Readonly<{
  disabled: boolean
  onStayFree: () => void
  t: UpgradeTextFn
  tokens: Tokens
}>) {
  return (
    <MotionPressable
      accessibilityRole="link"
      onPress={onStayFree}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={[styles.freeLink, disabled ? styles.disabledAction : null]}
    >
      <Text style={[styles.freeLinkText, { color: tokens.fg2 }]}>
        {t('upgrade.convert.stayFree')}
      </Text>
    </MotionPressable>
  )
}

/** The notes of a purchase: cancel anytime, the renewal, the provider handoff, and the Apple terms links on iPhone and iPad. */
export function PurchaseNotes({ t, tokens }: Readonly<{ t: UpgradeTextFn; tokens: Tokens }>) {
  const router = useRouter()
  const store = getStoreName(Platform.OS)
  return (
    <View style={styles.reassuranceCopy}>
      <Text style={[styles.reassurancePrimary, { color: tokens.fg2 }]}>
        {t('upgrade.convert.cancelAnytime')}
      </Text>
      <Text style={[styles.renewalNote, { color: tokens.fg3 }]}>
        {t(Platform.OS === 'ios' ? 'upgrade.appStore.autoRenewal' : 'upgrade.plans.renewalNote', { store })}
      </Text>
      <Text style={[styles.handoffNote, { color: tokens.fg3 }]}>
        {t(Platform.OS === 'ios' ? 'upgrade.appStore.paymentNote' : 'upgrade.convert.handOff', { store })}
      </Text>
      {Platform.OS === 'ios' ? <View style={{ gap: 8 }}>
        <Pressable accessibilityRole="link" onPress={() => router.push('/terms')}>
          <Text style={[styles.restoreLink, { color: tokens.fg2 }]}>{t('terms.title')}</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => router.push('/privacy')}>
          <Text style={[styles.restoreLink, { color: tokens.fg2 }]}>{t('privacy.title')}</Text>
        </Pressable>
      </View> : null}
    </View>
  )
}
