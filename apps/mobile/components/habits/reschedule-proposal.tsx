import { StyleSheet, Text, View } from 'react-native'
import { Band } from '@/components/kit/band'
import { usePaperTokens } from '@/components/kit/paper'
import { Caption, Lead } from '@/components/kit/words'
import { kitType } from '@/lib/theme'

export interface RescheduleProposalProps {
  proposedLabel: string
  dateLabel: string
  timeLabel: string | null
  scheduleLabel: string | null
  rationale: string
  disclosure: string
}

function ProposedPlan({ dateLabel, timeLabel, scheduleLabel }: Readonly<Pick<RescheduleProposalProps, 'dateLabel' | 'timeLabel' | 'scheduleLabel'>>) {
  const tokens = usePaperTokens()
  return <>
    <Text testID="reschedule-proposed-schedule" style={[kitType.bandTitle, styles.value, { color: tokens.fg1 }]}>{dateLabel}{timeLabel ? ` · ${timeLabel}` : ''}</Text>
    {scheduleLabel ? <Text style={[kitType.value, { color: tokens.fg1 }]}>{scheduleLabel}</Text> : null}
  </>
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
    <View style={styles.root}>
      <Band note={proposedLabel}><ProposedPlan dateLabel={dateLabel} timeLabel={timeLabel} scheduleLabel={scheduleLabel} /></Band>
      <Lead>{rationale}</Lead>
      <Caption>{disclosure}</Caption>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  value: { fontVariant: ['tabular-nums'] },
})
