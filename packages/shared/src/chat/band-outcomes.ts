/** How the band of a proposal shows the outcome of one change: `large` alone, `lead` once over the changes that share it, `small` under the name, or `none`. */
export type BandOutcome = 'large' | 'lead' | 'small' | 'none'

interface BandChange { meta: string; groupHeading?: string; indented?: boolean }

function joins(change: BandChange, before: BandChange | undefined): boolean {
  return Boolean(before && change.meta) && change.meta === before!.meta && !change.groupHeading && !change.indented && !before!.indented
}

/** Many changes never repeat one outcome: "Tomorrow" stands once over each habit that moves to it. */
export function bandOutcomes(changes: readonly BandChange[]): BandOutcome[] {
  if (changes.length === 1) return [changes[0]!.meta ? 'large' : 'none']
  return changes.map((change, index) => {
    if (!change.meta || joins(change, changes[index - 1])) return 'none'
    const next = changes[index + 1]
    return next && joins(next, change) ? 'lead' : 'small'
  })
}
