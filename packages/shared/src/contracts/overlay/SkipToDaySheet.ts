/** The sheet that skips a selection, or moves one turn of a habit, to its next occurrence or to a day that the person picks. */
export interface SkipToDaySheetProps {
  open: boolean
  today?: string
  /** False hides "Pick a day": see `canMoveTurnFrom`. */
  picksDay?: boolean
  /** The title of the sheet. The selection keeps "Skip to when?". */
  title?: string
  /** The label of the first way. The selection keeps "Next occurrence". */
  firstWayLabel?: string
  onClose: () => void
  onSkipNextOccurrence: () => void
  onSkipToDate: (toDate: string) => void
}
