'use client'

import dynamic from 'next/dynamic'
import type { AstraOfferProps } from '@orbit/shared/chat'
import { useAstraOffer } from '@/hooks/use-astra-offer'
import { useAstraAllowanceCopy } from '@/hooks/use-astra-allowance-copy'
import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import { ToolPill } from '@/components/kit/tool-pill'
import { IconButton } from '@/components/ui/icon-button'
import { ArrowUpRight, X } from '@/components/ui/icons'

const ReferralDrawer = dynamic(() => import('@/components/referral/referral-drawer').then((module) => module.ReferralDrawer))

export function AstraOffer(props: Readonly<AstraOfferProps>) {
  return props.action ? <ActiveAstraOffer {...props} /> : null
}

function ActiveAstraOffer(props: Readonly<AstraOfferProps>) {
  const t = useAstraAllowanceCopy()
  const offer = useAstraOffer(props)
  if (!props.action) return null
  return <>{offer.visible ? <div data-astra-offer="" className="flex min-w-0 flex-col gap-2">
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <ToolPill name={props.action.label} icon={props.action.kind === 'openSurface' ? ArrowUpRight : OrbitMascotIcon} disabled={offer.disabled} onPress={() => void offer.act()}>{props.action.label}</ToolPill>
      <IconButton label={t('chat.offers.dismiss')} disabled={offer.dismissDisabled} onClick={() => void offer.dismiss()}><X size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
    </div>
    <p role="status" className="text-sm text-[var(--fg-2)]">{offer.failed ? t('chat.offers.failed') : offer.reason ? t(offer.reason) : ''}</p>
  </div> : null}{offer.referralsOpen ? <ReferralDrawer open onOpenChange={offer.closeReferrals} /> : null}</>
}
