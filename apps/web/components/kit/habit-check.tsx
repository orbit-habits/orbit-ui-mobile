'use client'

import type { HabitCheckProps, PartDotsProps } from '@orbit/shared/contracts/kit'
import { Check, Plus, X } from '@/components/ui/icons'

/** The round check of a habit. With no `onPress` it is a mark that only says "done". */
export function HabitCheck({ checked, label, front = false, small = false, slip = false, disabled = false, pending = false, onPress }: Readonly<HabitCheckProps & { pending?: boolean }>) {
  const Mark = slip ? checked ? X : Plus : Check
  const mark = <i><Mark size={front ? 24 : 16} strokeWidth={3.2} aria-hidden="true" /></i>
  if (!onPress) return <span role="img" aria-label={label} data-front={front || undefined} data-small={small || undefined} data-slip={slip || undefined} className="k-check k-on">{mark}</span>
  return (
    <button type="button" data-habit-row-control="check" data-front={front || undefined} data-small={small || undefined} data-slip={slip || undefined} aria-pressed={checked} aria-label={label} disabled={disabled} aria-disabled={pending || undefined} className={`k-check${checked ? ' k-on' : ''}`} onClick={pending ? undefined : onPress}>
      {mark}
    </button>
  )
}

/** One dot for each sub-habit of a closed habit. The text next to it says the same number. */
export function PartDots({ done, total }: Readonly<PartDotsProps>) {
  return <i className="k-parts" aria-hidden="true">{Array.from({ length: total }, (_, index) => <i key={index} className={index < done ? 'k-on' : undefined} />)}</i>
}
