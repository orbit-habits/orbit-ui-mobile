/** How the band of a proposal shows the outcome of one change: `large` alone, `lead` once over the changes that share it, `small` under the name, or `none`. */
export type BandOutcome = 'large' | 'lead' | 'small' | 'none'

interface BandChange { meta: string; groupHeading?: string; depth?: number }

function joins(change: BandChange, before: BandChange | undefined): boolean {
  return Boolean(before && change.meta) && change.meta === before!.meta && !change.groupHeading
}

/** Many changes never repeat one outcome: "Tomorrow" stands once over each habit that moves to it, and then every other outcome of the card stands over its change too, so the days read as one list. In a card with groups the groups lead, so each outcome stays small under its name. */
export function bandOutcomes(changes: readonly BandChange[]): BandOutcome[] {
  if (changes.length === 1) return [changes[0]!.meta ? 'large' : 'none']
  if (changes.some((change) => change.depth)) return changes.map((change) => change.meta ? 'small' : 'none')
  const shares = changes.some((change, index) => joins(change, changes[index - 1]))
  return changes.map((change, index) => {
    if (!change.meta || joins(change, changes[index - 1])) return 'none'
    return shares ? 'lead' : 'small'
  })
}
