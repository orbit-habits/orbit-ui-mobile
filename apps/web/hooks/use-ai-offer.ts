'use client'

import { useState } from 'react'
import { createUseAiOffer, type AiOfferProps } from '@orbit/shared/chat'
import { useChatStore } from '@/stores/chat-store'
import { getAccountGeneration } from '@/lib/session-epoch'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { getHeldAccountId } from '@/stores/auth-store'
import { dismissChatOffers } from '@/app/actions/chat'
import { useChatNavigation } from '@/hooks/use-chat-navigation'

const useOffer = createUseAiOffer({
  useState, getSession: useChatStore.getState, getAccountGeneration,
  rememberDismissal: key => useChatStore.getState().dismissOffer(key),
  dismiss: async (conversationId, offerKeys) => {
    const result = await dismissChatOffers(conversationId, offerKeys, accountIntentWithOrigin(getHeldAccountId()))
    if (!result.ok) throw new Error(result.error)
  },
})

export function useAiOffer(props: AiOfferProps) {
  const conversationId = useChatStore(state => state.conversationId)
  useChatStore(state => state.dismissedOfferKeys)
  const navigate = useChatNavigation()
  const [referralsOpen, setReferralsOpen] = useState(false)
  const offer = useOffer(props, Boolean(conversationId), destination => {
    if (destination === 'referrals') setReferralsOpen(true)
    else navigate(destination)
  })
  return { ...offer, referralsOpen, closeReferrals: () => setReferralsOpen(false) }
}
