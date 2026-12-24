'use client'

import type { CSSProperties } from 'react'
import type { SkeletonProps } from '@orbit/shared/contracts/feedback'
import { useOneBeat } from '@/components/ui/use-one-beat'

const bone = (width: string, order: number) => ({ '--w': width, '--k': order }) as CSSProperties

function Lines({ rows, round }: Readonly<{ rows: number; round: 'none' | 'start' | 'end' }>) {
  return Array.from({ length: rows }, (_, index) => (
    <div key={index} data-settings-skeleton-row={round === 'none' ? '' : undefined} className="k-load-line">
      {round === 'start' ? <i data-round="" style={bone('24px', index)} /> : null}
      <span><i style={bone(`${[46, 34, 58, 40][index % 4]}%`, index)} /></span>
      <i data-round={round === 'end' ? '' : undefined} style={bone(round === 'end' ? '24px' : '40px', index)} />
    </div>
  ))
}

/** The place of a part that did not arrive yet. A whole page uses `PageSkeleton`. */
export function Skeleton(props: Readonly<SkeletonProps>) {
  useOneBeat()
  return (
    <div aria-busy={props.grouped ? undefined : true} aria-label={props.label} aria-hidden={props.grouped ? true : undefined} role={props.grouped ? undefined : 'progressbar'} data-variant={props.variant} className={`k-load-part${props.variant === 'fill' ? ' h-full' : ''}`}>
      {props.variant === 'fill' ? <i style={{ height: '100%', borderRadius: 'inherit' }} /> : null}
      {props.variant === 'habit-row' ? <Lines rows={1} round="end" /> : null}
      {props.variant === 'settings' ? <Lines rows={props.rows ?? 1} round="none" /> : null}
    </div>
  )
}

/** The face of a control that waits for its own request: a beat behind its label, in the shape of the control. */
export function SkeletonFace() {
  return (
    <span aria-hidden="true" data-slot="skeleton-face" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
      <Skeleton variant="fill" grouped />
    </span>
  )
}
