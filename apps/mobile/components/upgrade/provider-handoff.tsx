import { useEffect, useMemo } from 'react'
import { Animated, Text, View } from 'react-native'
import type { SubscriptionScreenState } from '@orbit/shared/utils'
import { motionDurations, motionEasings } from '@orbit/shared/theme'
import { Icon } from '@/components/ui/icon'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'
import { toAnimatedEasing, usePrefersReducedMotion } from '@/lib/motion'
import { styles } from './styles'
import type { Tokens, UpgradeTextFn } from './types'

export function ProviderHandoff({ provider, state, onManage, t, tokens }: Readonly<{
  provider: 'stripe' | 'play' | 'app_store'
  state: SubscriptionScreenState
  onManage: () => void
  t: UpgradeTextFn
  tokens: Tokens
}>) {
  const reducedMotion = usePrefersReducedMotion()
  const opening = state === 'portal-opening'
  const failed = state === 'portal-failed'
  const manageLabel = provider === 'app_store' ? 'upgrade.appStore.manage' : provider === 'play' ? 'upgrade.billing.actions.managePlay' : 'upgrade.billing.actions.manage'
  const opacity = useMemo(() => new Animated.Value(1), [])
  useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: opening ? 0.4 : 1,
      duration: reducedMotion ? 0 : motionDurations.fast,
      easing: toAnimatedEasing(motionEasings.standard),
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [opacity, opening, reducedMotion])
  return (
    <View style={{ gap: 12 }}>
      <View style={[styles.billingWell, { backgroundColor: tokens.bgWell, flexDirection: 'row' }]}>
        <Animated.View testID="billing-state-indication" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ opacity }}>
          <Icon name={provider === 'play' ? 'brand-google-play' : 'credit-card'} size={20} color={tokens.fg3} />
        </Animated.View>
        <Text style={[styles.billingSecondary, { color: tokens.fg2, flex: 1 }]}>
          {provider === 'app_store' ? t('upgrade.appStore.manageHint') : provider === 'play' ? t('upgrade.billing.actions.managePlayHint') : t('upgrade.billing.actions.manageHint')}
        </Text>
      </View>
      <View accessibilityRole="alert" accessibilityLiveRegion="assertive" style={failed
        ? [styles.billingWell, { backgroundColor: tokens.bgWell }]
        : { position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>
        {failed ? <>
          <Text style={[styles.billingBody, { color: tokens.fg1 }]}>{t(provider === 'stripe' ? 'upgrade.billing.portalFailed' : 'upgrade.billing.storeFailed')}</Text>
          <Text style={[styles.billingSecondary, { color: tokens.fg2 }]}>{t('upgrade.billing.portalFix')}</Text>
        </> : null}
      </View>
      <View style={{ alignItems: 'flex-start' }}>
        {failed ? <IconButton label={t('upgrade.billing.retry')} onClick={onManage}><RefreshCw size={20} /></IconButton> :         <PillButton variant="primary" loading={opening} disabled={state === 'offline'} onClick={onManage}>
          {t(manageLabel)}
        </PillButton>}
      </View>
      {state === 'offline' ? <Text style={[styles.billingSecondary, { color: tokens.fg2 }]}>{t('upgrade.billing.offline')}</Text> : null}
    </View>
  )
}
