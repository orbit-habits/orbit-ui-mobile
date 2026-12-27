
export type ProposedScope = 'field' | 'row' | 'block' | 'chip'

export const PROPOSED_RADIUS = {
  field: 12,
  row: 8,
  block: 20,
  chip: 999,
} as const satisfies Record<ProposedScope, number>

export type ProposedProps = {
  readonly appearance?: 'plain'
  readonly proposed: boolean
  readonly scope: ProposedScope
  readonly label: string
  readonly inset?: boolean
  readonly keepMounted?: boolean
  /** The subtree to tint with the proposed accent when `proposed` is true. */
  readonly children: React.ReactNode
}
