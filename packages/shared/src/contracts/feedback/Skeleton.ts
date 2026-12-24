/**
 * `label` names the placeholder to a screen reader. Pass `grouped` instead when several
 * placeholders stand for ONE thing that is loading, such as the rows of a list: each unit then
 * renders as decoration and the CALLER carries the single busy region and its name. Four
 * placeholders that each announce themselves are four announcements for one wait.
 */
export type SkeletonProps =
  | { variant: 'habit-row' | 'fill'; label: string; grouped?: never; rows?: never }
  | { variant: 'habit-row' | 'fill'; grouped: true; label?: never; rows?: never }
  | { variant: 'settings'; label: string; grouped?: never; rows?: number }
  | { variant: 'settings'; grouped: true; label?: never; rows?: number }
