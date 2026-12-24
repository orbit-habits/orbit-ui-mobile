'use client'

import { motion } from 'motion/react'
import { Skeleton } from '@/components/ui/skeleton'
import type { StatTileProps } from '@orbit/shared/contracts/display'
import { motionDurations, motionEasings, motionLayerTiming } from '@orbit/shared/theme'
import { useViewportMatch } from '@/hooks/use-viewport-match'

const ROLL = { duration: motionDurations.slow / 1000, ease: [...motionEasings.standard] as [number, number, number, number] }

function shownStatValue(props: StatTileProps): string {
  if (props.state === 'empty') return props.emptyLabel
  if (props.state === 'loading') return ''
  return String(props.value)
}

function TileValue({ shownValue, isEmpty, roll }: Readonly<{
  shownValue: string
  isEmpty: boolean
  roll: boolean
}>) {
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const rolling = roll && !reducedMotion
  return (
    <motion.span
      initial={rolling ? { y: motionLayerTiming.routeShift, opacity: 0 } : false}
      animate={{ y: 0, opacity: 1 }}
      transition={ROLL}
      data-figure-motion={roll ? (rolling ? 'roll' : 'still') : undefined}
      className="min-w-0 max-w-full"
      title={shownValue}
      style={{
        color: isEmpty ? 'var(--fg-3)' : 'var(--fg-1)',
        fontFamily: isEmpty ? 'var(--font-sans)' : 'var(--font-display)',
        letterSpacing: isEmpty ? undefined : '-0.04em',
        fontSize: isEmpty ? 15 : 24,
        fontWeight: isEmpty ? 500 : 600,
        fontVariantNumeric: 'tabular-nums',
        lineHeight: isEmpty ? 1.76 : 1.1,
        whiteSpace: 'nowrap',
      }}
    >
      {shownValue}
    </motion.span>
  )
}

export function StatTile(props: Readonly<StatTileProps>) {
  const { label, state = 'default' } = props
  const isEmpty = state === 'empty'
  const isLoading = state === 'loading'
  const shownValue = shownStatValue(props)
  const roll = (props.state === undefined || props.state === 'default') && props.roll === true

  return (
    <div
      className="flex min-w-0 flex-col items-start text-start"
      data-state={state}
      data-variant={isLoading ? 'stat-tile' : undefined}
      role={isLoading ? 'status' : undefined}
      aria-label={isLoading ? props.loadingLabel : undefined}
      aria-busy={isLoading || undefined}
    >
      {isLoading ? (
        <span aria-hidden="true" className="relative" style={{ width: '100%', maxWidth: 64, fontFamily: 'var(--font-display)', fontSize: 24, lineHeight: 1.1 }}>
          <span className="invisible">0</span><span className="absolute inset-x-0 top-1/2 h-[22px] -translate-y-1/2"><Skeleton variant="fill" grouped /></span>
        </span>
      ) : (
        roll ? <span className="flex min-w-0 max-w-full overflow-hidden"><TileValue shownValue={shownValue} isEmpty={isEmpty} roll /></span> : <TileValue shownValue={shownValue} isEmpty={isEmpty} roll={false} />
      )}
      <span
        className="relative min-w-0"
        style={{
          color: 'var(--fg-3)',
          fontFamily: 'var(--font-sans)',
          fontSize: 13,
          lineHeight: '19px',
          whiteSpace: 'nowrap',
        }}
      >
        {isLoading ? <><span className="invisible" aria-hidden="true">{label}</span><span aria-hidden="true" className="absolute inset-y-0 start-0 w-2/3"><Skeleton variant="fill" grouped /></span></> : label}
      </span>
    </div>
  )
}
