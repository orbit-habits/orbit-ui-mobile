'use client'

import type { ReactNode } from 'react'
import { Chip } from '@/components/ui/chip'
import { ChevronRight } from '@/components/ui/icons'
import { Proposed } from '@/components/ui/proposed'
import { Skeleton } from '@/components/ui/skeleton'

export interface SummaryChipValue {
  key: string
  /** The name of the value. It joins the accessible name and never shows on the screen. */
  label: string
  value: string
  /** A value with no press is read only. */
  onPress?: () => void
  proposed?: boolean
  /** A locked value shows disabled and adds the locked word to its accessible name. */
  locked?: boolean
}

interface SummaryCardProps {
  lead?: ReactNode
  title: string
  titleLabel: string
  onTitlePress: () => void
  chips: readonly SummaryChipValue[]
  proposedLabel: string
  lockedLabel: string
}

/** The summary of a guided flow: the title on top and each value as a chip. A press on a value opens its step. */
export function SummaryCard({ lead, title, titleLabel, onTitlePress, chips, proposedLabel, lockedLabel }: Readonly<SummaryCardProps>) {
  return (
    <div data-summary-card="" className="flex min-w-0 flex-col items-center gap-4 rounded-[20px] bg-[var(--bg-card)] px-4 py-6">
      {lead ? <div className="flex items-center justify-center gap-3">{lead}</div> : null}
      <button type="button" aria-label={`${titleLabel}, ${title}`} onClick={onTitlePress}
        className="min-h-12 max-w-full break-words text-center text-[22px] font-medium leading-[1.2] text-[var(--fg-1)]">{title}</button>
      <div className="flex min-w-0 flex-wrap justify-center gap-2">
        {chips.map(({ key, label, value, onPress, proposed = false, locked = false }) => (
          <div key={key} className="max-w-full min-w-0">
            <Proposed proposed={proposed} scope="chip" label={proposedLabel}>
              <Chip whole disabled={locked} onClick={locked ? undefined : onPress} ariaLabel={locked ? `${label}, ${value}, ${lockedLabel}` : `${label}, ${value}`}>{value}</Chip>
            </Proposed>
          </div>
        ))}
      </div>
    </div>
  )
}

/** One centred link row under the card. */
export function SummaryLink({ label, onPress }: Readonly<{ label: string; onPress: () => void }>) {
  return (
    <button type="button" onClick={onPress} className="flex min-h-12 items-center justify-center gap-2 text-center text-base text-[var(--fg-2)]">
      <span>{label}</span>
      <ChevronRight aria-hidden="true" focusable="false" size={20} color="var(--fg-2)" strokeWidth={1.5} />
    </button>
  )
}

/** The shape of the card and of the link row while the stored values load. */
export function SummaryCardSkeleton() {
  return (
    <>
      <div className="h-[200px] overflow-hidden rounded-[20px]"><Skeleton variant="fill" grouped /></div>
      <div className="h-12 overflow-hidden rounded-[12px]"><Skeleton variant="fill" grouped /></div>
    </>
  )
}
