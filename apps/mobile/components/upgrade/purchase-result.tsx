import { MomentOverlay } from '@/components/ui/moment-overlay'
import { IconButton } from '@/components/ui/icon-button'
import { X } from '@/components/ui/icons'
import { useTranslation } from 'react-i18next'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import type { BillingDetails } from '@orbit/shared/types/subscription'
import { formatPurchaseResult, resolvePurchaseResult } from '@orbit/shared/utils'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'

/**
 * The result of a confirmed purchase: what the person has now and until when. It opens only after the
 * subscription read reports Pro. Its one action returns the person to the place the `from` of the visit
 * names, or opens Today when it names none.
 */
export function PurchaseResult({ purchaseConfirmed, status, billing, timeZone, returnsToOrigin, onOpen, onClose }: Readonly<{
  purchaseConfirmed: boolean
  status: SubscriptionStatus | null
  billing: BillingDetails | null
  timeZone: string | null | undefined
  returnsToOrigin: boolean
  onOpen: () => void
  onClose: () => void
}>) {
  const { t, i18n } = useTranslation()
  const result = purchaseConfirmed ? resolvePurchaseResult(status, billing) : null
  if (!result) return null
  return (
    <MomentOverlay label={t('pro.on.title').replace('|', ' ')} onClose={onClose}>
      <MomentScreen
        paper="moment"
        title={t('pro.on.title')}
        max={44}
        line={formatPurchaseResult(result, i18n.language, timeZone, t)}
        scene={{ act: 'present', options: { target: 'sky' } }}
        ways={<>
          <PillButton onClick={onOpen}>{t(returnsToOrigin ? 'common.back' : 'result.account.openToday')}</PillButton>
          <IconButton label={t('common.close')} onClick={onClose}><X size={20} strokeWidth={2} /></IconButton>
        </>}
      />
    </MomentOverlay>
  )
}
