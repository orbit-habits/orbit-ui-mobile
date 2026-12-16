'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { animate, motion, useMotionValue } from 'motion/react'
import { motionDurations, motionEasings, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import type { CelebrationQueueItem } from '@orbit/shared/stores'
import { X } from '@/components/ui/icons'
import { Button } from '@/components/ui/pill-button'
import { OrbitHop } from '@/components/ui/orbit-hop'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { plural } from '@/lib/plural'
import { useFlag } from '@/hooks/use-flag'
import type { useUIStore } from '@/stores/ui-store'
import { DailyStreakMoment } from './daily-streak-moment'
import { useCelebrationPresentation } from './use-celebration-presentation'

function getCelebrationCopy(
  active: NonNullable<ReturnType<typeof useUIStore.getState>['activeCelebration']>,
): {
  eyebrowKey: string
  lineKey: string
  values: Record<string, string | number>
  pluralCount?: number
} {
  switch (active.kind) {
    case 'daily-streak':
    case 'streak':
      return {
        eyebrowKey: 'celebration.streak.eyebrow',
        lineKey: 'celebration.streak.line',
        values: { count: active.payload.streak },
      }
    case 'goal-completed': {
      const unit = active.payload.unit.trim()
      return {
        eyebrowKey: 'celebration.goal.eyebrow',
        lineKey: unit ? 'celebration.goal.line' : 'celebration.goal.lineWithoutUnit',
        values: unit
          ? { name: active.payload.name, count: active.payload.count, unit }
          : { name: active.payload.name, count: active.payload.count },
      }
    }
    case 'level-up':
      return {
        eyebrowKey: 'celebration.level.eyebrow',
        lineKey: 'celebration.level.line',
        values: { level: active.payload.level },
      }
    case 'all-done':
      return {
        eyebrowKey: 'celebration.day.eyebrow',
        lineKey: 'celebration.day.line',
        values: { count: active.payload.count },
        pluralCount: active.payload.count,
      }
  }
}

export function CelebrationItem({ active, reduced, closeRef, complete, beforeDismiss }: {
  active: CelebrationQueueItem
  reduced: boolean
  closeRef: React.RefObject<HTMLButtonElement | null>
  complete: () => void
  beforeDismiss: () => void
}) {
  const t = useTranslations()
  const guided = useFlag('orbit_guided_flows')
  const daily = active.kind === 'daily-streak'
  const { eyebrowKey, lineKey, values, pluralCount } = getCelebrationCopy(active)
  const translatedLine = t(lineKey, values)
  const line = pluralCount === undefined ? translatedLine : plural(translatedLine, pluralCount)
  const label = daily ? plural(t('streakDisplay.badge.tooltip', { count: active.payload.streak }), active.payload.streak) : line
  const [announcement, setAnnouncement] = useState('')
  const announced = useRef(false)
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
  return (
    <motion.section aria-label={label} data-celebration-panel={daily ? undefined : ''}
      data-daily-streak-moment={daily ? '' : undefined} data-phase={phase} data-motion={reduced ? 'static' : 'animated'}
      data-entering={entering || undefined} style={{ y, opacity }}
      onFocusCapture={() => presentation.pause('focus', true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) presentation.pause('focus', false) }}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') presentation.pause('hover', true) }}
      onPointerLeave={() => presentation.pause('hover', false)}
      className={daily
        ? 'celebration-notice flex flex-wrap items-center gap-[12px] rounded-[20px] bg-[var(--bg-elev)] p-4 shadow-[var(--sh-2),inset_0_0_0_1px_var(--hairline)]'
        : 'celebration-notice flex flex-wrap items-center gap-4 rounded-[20px] bg-[var(--bg-elev)] p-6 shadow-[var(--sh-2),inset_0_0_0_1px_var(--hairline)]'}>
      <span role="status" aria-atomic="true" className="sr-only">{announcement}</span>
      <span aria-hidden="true" data-celebration-mark="" className="flex size-[48px] shrink-0 items-center justify-center">{guided ? <OrbitHop active={!daily && !reduced} className="flex"><OrbitMascot size={48} state="feliz" still /></OrbitHop> : <OrbitMascot size={48} state="feliz" still />}</span>
      {daily ? <DailyStreakMoment streak={active.payload.streak} entering={entering} /> : (
        <div className="celebration-copy min-w-0 flex-1" aria-hidden="true">
          <p className="font-mono text-xs uppercase tracking-[0.06em] text-[var(--fg-3)]">{t(eyebrowKey)}</p>
          <p className="text-[17px] leading-[1.45] text-[var(--fg-1)]">{line}</p>
        </div>
      )}
      <Button buttonRef={closeRef} variant="ghost" quiet iconOnly minimumHeight={TOUCH_TARGET_MIN}
        label={t('celebration.close')} disabled={phase === 'manual-exit'} onClick={dismiss}>
        <X aria-hidden="true" size={20} />
      </Button>
    </motion.section>
  )
}
