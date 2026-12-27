'use client'

import { celebrationMoment } from '@orbit/shared/utils/celebration-moment'
import { MomentScreen } from '@/components/kit/screens'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { animate, motion, useMotionValue } from 'motion/react'
import { motionDurations, motionEasings } from '@orbit/shared/theme'
import type { CelebrationQueueItem } from '@orbit/shared/stores'
import { PillButton } from '@/components/ui/pill-button'
import { Share2 } from '@/components/ui/icons'
import { useOverlayEscape } from '@/hooks/use-overlay-escape'
import { useUIStore } from '@/stores/ui-store'
import { plural } from '@orbit/shared/utils/plural'
import { useCelebrationPresentation } from './use-celebration-presentation'

export function CelebrationItem({ active, reduced, closeRef, complete, beforeDismiss, onShare }: {
  active: CelebrationQueueItem
  reduced: boolean
  closeRef: React.RefObject<HTMLButtonElement | null>
  complete: () => void
  beforeDismiss: () => void
  onShare: () => void
}) {
  const t = useTranslations()
  const daily = active.kind === 'daily-streak'
  const moment = celebrationMoment(active, t, { wide: useIsWideDesktop() })
  const label = daily ? plural(t('streakDisplay.badge.tooltip', { count: active.payload.streak }), active.payload.streak) : moment.line
  const [announcement, setAnnouncement] = useState('')
  const overlayId = useId()
  useEffect(() => {
    useUIStore.getState().registerOpenOverlay(overlayId)
    return () => useUIStore.getState().unregisterOpenOverlay(overlayId)
  }, [overlayId])
  const announced = useRef(false)
  const shareRef = useRef<HTMLSpanElement>(null)
  const { presentation, snapshot } = useCelebrationPresentation(active.id, daily, reduced, complete)
  const { phase, revision, hidden } = snapshot
  const exiting = phase === 'manual-exit' || phase === 'automatic-exit'
  const entering = phase === 'enter' && !reduced && !hidden
  const y = useMotionValue(0)
  const opacity = useMotionValue(1)
  useEffect(() => {
    if (announced.current) return
    const timeout = setTimeout(() => { announced.current = true; setAnnouncement(label) }, 0)
    return () => clearTimeout(timeout)
  }, [label])
  useLayoutEffect(() => {
    if (reduced || hidden) { y.set(0); opacity.set(1); return }
    if (phase === 'hold') { y.set(0); opacity.set(1); return }
    if (phase === 'enter') y.set(12)
    const transition = { duration: (exiting ? motionDurations.base : motionDurations.slow) / 1000,
      ease: [...(exiting ? motionEasings.exit : motionEasings.enter)] as [number, number, number, number] }
    const movement = animate(y, exiting ? 12 : 0, transition)
    const fade = exiting ? animate(opacity, 0, { ...transition, onComplete: () => presentation.finishExit(revision) }) : null
    return () => { movement.stop(); fade?.stop() }
  }, [exiting, hidden, opacity, phase, presentation, reduced, revision, y])
  const dismiss = () => { if (phase === 'manual-exit') return; beforeDismiss(); presentation.dismiss() }
  useOverlayEscape({ open: true, onDismiss: dismiss, restoreFocus: false })
  const hold = useEffectEvent(dismiss)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key !== 'Tab' && event.key !== 'Escape' && !shareRef.current?.contains(event.target as Node)) hold() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <motion.section aria-label={label} data-celebration-panel={daily ? undefined : ''}
      data-daily-streak-moment={daily ? '' : undefined} data-phase={phase} data-motion={reduced ? 'static' : 'animated'}
      data-entering={entering || undefined} style={{ y, opacity }}
      onPointerDown={dismiss}
      onFocusCapture={() => presentation.pause('focus', true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) presentation.pause('focus', false) }}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') presentation.pause('hover', true) }}
      onPointerLeave={() => presentation.pause('hover', false)}
      data-paper="moment" className="fixed inset-0 z-modal flex flex-col pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]">
      <span role="status" aria-atomic="true" className="sr-only">{announcement}</span>
      <MomentScreen
        paper="moment"
        figure={moment.figure ?? undefined}
        figureHidden
        title={moment.title}
        max={46}
        line={moment.line}
        scene={{ act: moment.scene.act, options: moment.scene.options }}
        ways={<>
          {moment.shares ? <span ref={shareRef} className="contents" onPointerDown={(event) => event.stopPropagation()}><PillButton leadingIcon={<Share2 size={20} strokeWidth={2} aria-hidden="true" />} onClick={() => { onShare(); dismiss() }}>{t('milestoneShare.share')}</PillButton></span> : null}
          <PillButton ref={closeRef} variant={moment.shares ? 'ghost' : 'primary'} disabled={phase === 'manual-exit'} onClick={dismiss}>{t('celebration.close')}</PillButton>
        </>}
      />
    </motion.section>
  )
}
