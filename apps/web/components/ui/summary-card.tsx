'use client'

import type { ReactNode } from 'react'
import { Chip } from '@/components/ui/chip'
import { ChevronRight } from '@/components/ui/icons'
import { Proposed } from '@/components/ui/proposed'

/** One summary value. `label` names the value in the accessible name only. A value with no `onPress` is a read-only chip. A locked value shows disabled and adds the locked word. A `wrap` value holds text that the person wrote, so its chip can wrap inside the card. */
export type SummaryChipValue = Readonly<{ key: string; label: string; value: string; leading?: ReactNode; onPress?: () => void; proposed?: boolean; locked?: boolean; wrap?: boolean }>
type SummaryCardProps = Readonly<{ lead: ReactNode; title: string; titleLabel: string; onTitlePress: () => void; chips: readonly SummaryChipValue[]; proposedLabel: string; lockedLabel: string }>

/** The summary of a guided flow: the title on top and each value as a chip. A press on a value opens its step. */
export function SummaryCard({ lead, title, titleLabel, onTitlePress, chips, proposedLabel, lockedLabel }: SummaryCardProps) {
  return (
    <div data-summary-card="" className="flex w-full min-w-0 flex-col items-center gap-4 rounded-[20px] bg-[var(--bg-card)] px-4 py-6 short:gap-2 short:py-4">
      {lead ? <div className="flex items-center justify-center gap-3">{lead}</div> : null}
      <button type="button" aria-label={`${titleLabel}, ${title}`} onClick={onTitlePress}
        className="min-h-12 w-full cursor-pointer break-words text-center text-[22px] font-medium leading-[1.2] text-[var(--fg-1)] transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:text-[var(--fg-2)]">{title}</button>
      <div className="flex w-full min-w-0 flex-wrap justify-center gap-2">
        {chips.map(({ key, label, value, leading, onPress, proposed = false, locked = false, wrap = false }) => (
          <div key={key} className={wrap ? 'min-w-0 max-w-full' : 'shrink-0'}>
            <Proposed proposed={proposed} scope="chip" label={proposedLabel}>
              <Chip whole={!wrap} wrap={wrap} leading={leading} disabled={locked} onClick={locked ? undefined : onPress} ariaLabel={locked ? `${label}, ${value}, ${lockedLabel}` : `${label}, ${value}`}>{value}</Chip>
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
    <button type="button" onClick={onPress} className="flex min-h-12 cursor-pointer items-center justify-center gap-2 text-center text-base text-[var(--fg-2)] transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:text-[var(--fg-1)]">
      <span>{label}</span>
      <ChevronRight aria-hidden="true" focusable="false" size={20} color="currentColor" strokeWidth={1.5} />
    </button>
  )
}
