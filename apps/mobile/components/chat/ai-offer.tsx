import { SECONDARY_TEXT_SIZE } from '@orbit/shared/theme'
import { StyleSheet, Text, View } from 'react-native'
import type { AiOfferProps } from '@orbit/shared/chat'
import { useAiOffer } from '@/hooks/use-ai-offer'
import { useAiAllowanceCopy } from '@/hooks/use-ai-allowance-copy'
import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import { ToolPill } from '@/components/kit/tool-pill'
import { ReferralDrawer } from '@/components/referral/referral-drawer'
import { IconButton } from '@/components/ui/icon-button'
import { ArrowUpRight, X } from '@/components/ui/icons'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'

export function AiOffer(props: Readonly<AiOfferProps>) {
  return props.action ? <ActiveAiOffer {...props} /> : null
}

function ActiveAiOffer(props: Readonly<AiOfferProps>) {
  const t = useAiAllowanceCopy()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const offer = useAiOffer(props)
  if (!props.action) return null
  return <>{offer.visible ? <View testID="ai-offer" style={styles.slot}>
    <View style={styles.actions}>
      <ToolPill name={props.action.label} icon={props.action.kind === 'openSurface' ? ArrowUpRight : OrbitMascotIcon} disabled={offer.disabled} onPress={() => void offer.act()}>{props.action.label}</ToolPill>
      <IconButton label={t('chat.offers.dismiss')} disabled={offer.dismissDisabled} onClick={() => void offer.dismiss()}><X size={20} strokeWidth={1.5} accessible={false} /></IconButton>
    </View>
    <Text accessibilityLiveRegion="polite" style={{ color: tokens.fg2, fontSize: SECONDARY_TEXT_SIZE }}>{offer.failed ? t('chat.offers.failed') : offer.reason ? t(offer.reason) : ''}</Text>
  </View> : null}<ReferralDrawer open={offer.referralsOpen} onClose={offer.closeReferrals} /></>
}

const styles = StyleSheet.create({
  slot: { minWidth: 0, gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
})
