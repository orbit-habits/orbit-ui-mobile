'use client'

import { getMediaQuery, mediaQueryMatches } from '@/lib/media-query'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isStreakCelebrationMilestone } from '@orbit/shared/stores'
import { useAccountGeneration, useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useUIStore } from '@/stores/ui-store'
import dynamic from 'next/dynamic'

const CelebrationItem = dynamic(
  () => import('./celebration-item').then((module) => module.CelebrationItem),
  { loading: () => null },
)

const reduceQuery = '(prefers-reduced-motion: reduce)'
function subscribeReducedMotion(listener: () => void) {
  const query = getMediaQuery(reduceQuery)
  if (!query) return () => {}
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}
function readReducedMotion() { return mediaQueryMatches(reduceQuery, true) }
function serverReducedMotion() { return true }

const ShareCardSheet = dynamic(
  () => import('@/components/share/share-card-sheet').then((module) => module.ShareCardSheet),
  { loading: () => null },
)

export function CelebrationPanel() {
  const [sharing, setSharing] = useAccountScopedState(false)
  return <>
    <ActiveCelebration onShare={() => setSharing(true)} />
    {sharing ? <ShareCardSheet onClose={() => setSharing(false)} /> : null}
  </>
}

function ActiveCelebration({ onShare }: Readonly<{ onShare: () => void }>) {
  const active = useUIStore((state) => state.activeCelebration)
  const generation = useAccountGeneration()
  const [observed, setObserved] = useState({ id: active?.id, generation })
  if (observed.id !== active?.id) setObserved({ id: active?.id, generation })
  const reduced = useSyncExternalStore(subscribeReducedMotion, readReducedMotion, serverReducedMotion)
  const closeRef = useRef<HTMLButtonElement>(null)
  const originRef = useRef<HTMLElement | null>(null)
  const transferFocus = useRef(false)
  const pendingFocus = useRef(false)
  useEffect(() => {
    const relinquish = (event: Event) => {
      if (event.target !== closeRef.current) pendingFocus.current = false
    }
    document.addEventListener('pointerdown', relinquish, true)
    document.addEventListener('focusin', relinquish, true)
    return () => {
      document.removeEventListener('pointerdown', relinquish, true)
      document.removeEventListener('focusin', relinquish, true)
    }
  }, [])
  const complete = () => {
    const shouldTransfer = pendingFocus.current && generation === getAccountGeneration()
      && (document.activeElement === closeRef.current || document.activeElement === document.body)
    transferFocus.current = false
    pendingFocus.current = false
    if (!active) return
    useUIStore.getState().completeActiveCelebration(active.id)
    if (!shouldTransfer) return
    if (useUIStore.getState().activeCelebration) transferFocus.current = true
    else if (originRef.current?.isConnected) originRef.current.focus({ preventScroll: true })
    else {
      const main = document.querySelector<HTMLElement>('main')
      if (main) { main.tabIndex = -1; main.focus({ preventScroll: true }) }
    }
  }
  useLayoutEffect(() => {
    if (generation !== observed.generation) { pendingFocus.current = false; transferFocus.current = false; originRef.current = null; return }
    if (transferFocus.current) { transferFocus.current = false; closeRef.current?.focus({ preventScroll: true }); return }
    pendingFocus.current = false
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) originRef.current = document.activeElement
  }, [active?.id, generation, observed.generation])
  if (!active || observed.generation !== generation) return null
  if (active.kind === 'streak' && !isStreakCelebrationMilestone(active.payload.streak)) return null
  return <CelebrationItem key={active.id} active={active} reduced={reduced} closeRef={closeRef} complete={complete} onShare={onShare}
    beforeDismiss={() => { pendingFocus.current = document.activeElement === closeRef.current }} />
}
