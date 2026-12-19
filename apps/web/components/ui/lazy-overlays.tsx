'use client'

import { useState, useSyncExternalStore } from 'react'
import dynamic from 'next/dynamic'
import { getTrialExpired, TRIAL_EXPIRED_SEEN_KEY } from '@orbit/shared/utils'
import type { Profile } from '@orbit/shared/types/profile'
import { useUIStore } from '@/stores/ui-store'

// WHY: These overlays are closed on the first paint of `/`, so the code of each one loads at its first open. https://nextjs.org/docs/app/guides/lazy-loading
export const LazyPromptSheet = dynamic(
  () => import('./prompt-sheet').then((module) => module.PromptSheet),
  { ssr: false },
)
const TrialExpiredModal = dynamic(
  () => import('./trial-expired-modal').then((module) => module.TrialExpiredModal),
  { ssr: false },
)
const CelebrationPanel = dynamic(
  () => import('@/components/gamification/celebration-panel').then((module) => module.CelebrationPanel),
  { ssr: false },
)

function subscribeToTrialFlag() { return () => {} }
function readOldTrialFlag() { return localStorage.getItem(TRIAL_EXPIRED_SEEN_KEY) !== null }
function readServerTrialFlag() { return false }

export function LazyTrialExpiredModal({ profile }: Readonly<{ profile: Profile | undefined }>) {
  // WHY: The modal also moves the old seen flag, which has no account, to the held account. That move needs no expired trial. https://github.com/thomasluizon/orbit-tickets/issues/2374
  const hasOldFlag = useSyncExternalStore(subscribeToTrialFlag, readOldTrialFlag, readServerTrialFlag)
  return getTrialExpired(profile) || hasOldFlag ? <TrialExpiredModal /> : null
}

export function LazyCelebrationPanel() {
  const celebrating = useUIStore((state) => state.activeCelebration !== null)
  const [opened, setOpened] = useState(celebrating)
  if (celebrating && !opened) setOpened(true)
  // WHY: The panel stays mounted after its first open, because it holds the element that gets the focus back. https://react.dev/learn/preserving-and-resetting-state
  return opened ? <CelebrationPanel /> : null
}
