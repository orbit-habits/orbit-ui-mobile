import { Band } from '@/components/kit/band'

export interface RescheduleProposalProps {
  proposedLabel: string
  dateLabel: string
  timeLabel: string | null
  scheduleLabel: string | null
  rationale: string
  disclosure: string
}

/** The Astra reschedule proposal inside the Hoje reschedule sheet. */
export function RescheduleProposal({
  proposedLabel,
  dateLabel,
  timeLabel,
  scheduleLabel,
  rationale,
  disclosure,
}: Readonly<RescheduleProposalProps>) {
  return (
    <div className="flex flex-col gap-3">
      <Band note={proposedLabel}>
        <strong data-testid="reschedule-proposed-schedule">{dateLabel}{timeLabel ? ` · ${timeLabel}` : ''}</strong>
        {scheduleLabel ? <small>{scheduleLabel}</small> : null}
      </Band>
      <p className="k-lead">{rationale}</p>
      <p className="k-cap">{disclosure}</p>
    </div>
  )
}
