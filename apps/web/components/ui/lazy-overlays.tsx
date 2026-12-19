'use client'

import { useId, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import dynamic from 'next/dynamic'
import { buildAccountScopedStorageKey, getTrialExpired, readAccountScopedFlag, TRIAL_EXPIRED_SEEN_KEY } from '@orbit/shared/utils'
import type { Profile } from '@orbit/shared/types/profile'
import { useHeldAccountId } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

// WHY: These overlays are closed on the first paint of `/`, so the code of each one loads at its first open. https://nextjs.org/docs/app/guides/lazy-loading
export const LazyPromptSheet = dynamic(
  () => import('./prompt-sheet').then((module) => module.PromptSheet),
  { ssr: false },
)

// WHY: The trial notice comes before the other prompts, so it holds the prompt place while its code loads. React runs this cleanup before the effects of the loaded notice. https://react.dev/reference/react/Suspense
function HoldPromptPlace() {
  const holdId = useId()
  useLayoutEffect(() => {
    useUIStore.getState().tryReservePromptOverlay(holdId)
    return () => useUIStore.getState().unregisterOpenOverlay(holdId)
  }, [holdId])
  return null
}
const TrialExpiredModal = dynamic(
  () => import('./trial-expired-modal').then((module) => module.TrialExpiredModal),
  { ssr: false, loading: () => <HoldPromptPlace /> },
)
const CelebrationPanel = dynamic(
  () => import('@/components/gamification/celebration-panel').then((module) => module.CelebrationPanel),
  { ssr: false },
)

function subscribeToTrialFlag() { return () => {} }
function readServerTrialFlag() { return false }

export function LazyTrialExpiredModal({ profile }: Readonly<{ profile: Profile | undefined }>) {
  const accountId = useHeldAccountId()
  // WHY: These are the conditions of the modal itself: an expired trial that the account did not see, or an old seen flag to move to the account. https://github.com/thomasluizon/orbit-tickets/issues/2374
  const needed = useSyncExternalStore(subscribeToTrialFlag, () => {
    if (accountId === null) return false
    const scopedValue = localStorage.getItem(buildAccountScopedStorageKey(TRIAL_EXPIRED_SEEN_KEY, accountId))
    const { seen, adoptsLegacy } = readAccountScopedFlag(scopedValue, localStorage.getItem(TRIAL_EXPIRED_SEEN_KEY))
    return adoptsLegacy || (!seen && getTrialExpired(profile))
  }, readServerTrialFlag)
  const [opened, setOpened] = useState(needed)
  if (needed && !opened) setOpened(true)
  return opened ? <TrialExpiredModal /> : null
}

export function LazyCelebrationPanel() {
  const celebrating = useUIStore((state) => state.activeCelebration !== null)
  const [opened, setOpened] = useState(celebrating)
  if (celebrating && !opened) setOpened(true)
  // WHY: The panel stays mounted after its first open, because it holds the element that gets the focus back. https://react.dev/learn/preserving-and-resetting-state
  return opened ? <CelebrationPanel /> : null
}
