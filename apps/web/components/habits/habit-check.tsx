import { useEffect, useRef, useState } from 'react'
import { animate } from 'motion/react'
import { motionSprings, resolveMotionPreset } from '@orbit/shared/theme'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import { HABIT_CHECK_PATH, HABIT_CHECK_PERIMETER, HABIT_CHECK_SIZE, HABIT_CHECK_STROKE, habitCheckProgress } from '@orbit/shared/utils/habit-row-status'
import { Check, Plus, X } from '@/components/ui/icons'
import { useListBulk, useListScope } from '@/components/motion/list-motion'
import { useViewportMatch } from '@/hooks/use-viewport-match'

interface HabitCheckProps {
  status: HabitStatus
  label?: string
  unavailable?: boolean
  progress?: { done: number; total: number }
  slipped?: boolean
}

/** The sign of a habit to avoid: a plus while it is open, an X after a slip. It has no red, because a slip is not an error. */
export function SlipMark({ slipped }: Readonly<{ slipped: boolean }>) {
  return slipped
    ? <X aria-hidden="true" data-habit-check-slip="logged" className="relative" size={16} strokeWidth={2} color="var(--fg-1)" />
    : <Plus aria-hidden="true" data-habit-check-slip="open" className="relative" size={16} strokeWidth={2} color="var(--fg-2)" />
}

function ringColor(status: HabitStatus, hasProgress: boolean, slipped: boolean | undefined): string {
  if (hasProgress) return 'var(--track-empty)'
  if (status === 'bad') return slipped ? 'var(--fg-1)' : 'var(--status-empty)'
  return { empty: 'var(--status-empty)', done: 'var(--fg-1)', overdue: 'var(--status-overdue)' }[status]
}

function CheckProgressStroke({ ratio }: Readonly<{ ratio: number }>) {
  return <svg aria-hidden="true" width={HABIT_CHECK_SIZE} height={HABIT_CHECK_SIZE} className="absolute inset-0">
    <path d={HABIT_CHECK_PATH} fill="none" stroke="var(--primary)"
      strokeWidth={HABIT_CHECK_STROKE} strokeDasharray={`${ratio * HABIT_CHECK_PERIMETER} ${HABIT_CHECK_PERIMETER}`} strokeLinecap="round" />
  </svg>
}

function useCompletionSettle(done: boolean): number | null {
  const reduced = useViewportMatch('(prefers-reduced-motion: reduce)')
  const scope = useListScope()
  const bulk = useListBulk()
  const [previous, setPrevious] = useState({ done, scope })
  const [logged, setLogged] = useState(false)
  if (done !== previous.done || scope !== previous.scope) {
    setPrevious({ done, scope })
    setLogged(done && scope === previous.scope && !bulk)
  }
  return logged && !reduced ? resolveMotionPreset('success-feedback').scaleFrom : null
}

export function HabitCheck({ status, label, unavailable = false, progress, slipped = status === 'bad' ? true : undefined }: Readonly<HabitCheckProps>) {
  const ratio = habitCheckProgress(progress)
  const done = status === 'done' || (status !== 'bad' && progress !== undefined && ratio === 1)
  const settleFrom = useCompletionSettle(done)
  const checkRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const check = checkRef.current
    if (settleFrom === null || !check) return
    const settle = animate(settleFrom, 1, {
      type: 'spring', ...motionSprings.completion,
      onUpdate: (scale) => { check.style.transform = `scale(${scale})` },
      onComplete: () => check.style.removeProperty('transform'),
    })
    return () => {
      settle.stop()
      check.style.removeProperty('transform')
    }
  }, [settleFrom])
  if (unavailable) return (
    <span data-habit-check="" data-focus-ring-owner="" data-status="unavailable"
      role={label ? 'img' : undefined} aria-label={label}
      className="habit-check-motion relative inline-flex shrink-0 items-center justify-center rounded-full"
      style={{ width: HABIT_CHECK_SIZE, height: HABIT_CHECK_SIZE, background: 'var(--bg-well)', boxShadow: 'none' }} />
  )
  const color = ringColor(status, progress !== undefined, slipped)
  return (
    <span ref={checkRef} data-habit-check="" data-focus-ring-owner="" data-status={status}
      data-habit-check-settle={settleFrom === null ? undefined : ''}
      role={label ? 'img' : undefined} aria-label={label}
      className="habit-check-motion relative inline-flex shrink-0 items-center justify-center rounded-full"
      style={{ width: HABIT_CHECK_SIZE, height: HABIT_CHECK_SIZE, background: done ? 'var(--fg-1)' : 'var(--habit-check-feedback, transparent)', boxShadow: done ? 'none' : `inset 0 0 0 ${HABIT_CHECK_STROKE}px ${color}`,
        // WHY: the tick has the canvas colour, so a fill that fades in hides it on the first frames https://web.dev/articles/rail
        transition: done ? 'none' : undefined }}>
      {done ? <span data-habit-check-feedback="" aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit]" /> : null}
      {done ? <Check aria-hidden="true" className="relative" size={16} strokeWidth={2.5} color="var(--bg)" /> : null}
      {!done && ratio > 0 ? <CheckProgressStroke ratio={ratio} /> : null}
      {slipped === undefined ? null : <SlipMark slipped={slipped} />}
    </span>
  )
}
