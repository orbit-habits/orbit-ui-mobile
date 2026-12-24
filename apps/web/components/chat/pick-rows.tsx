'use client'

import { Check } from '@/components/ui/icons'

const LEADING_EMOJI = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u

type PickRow = Readonly<{ id: string; label: string; description?: string; selected: boolean; disabled?: boolean }>

/** The things to pick: one column of rows, each with the emoji of the thing, its name and a circle. */
export function PickRows({ label, rows, onToggle }: Readonly<{ label: string; rows: readonly PickRow[]; onToggle: (id: string) => void }>) {
  return <fieldset aria-label={label} className="min-w-0 cv-pick">
    {rows.map((row) => {
      const emoji = LEADING_EMOJI.exec(row.label)
      const name = emoji ? row.label.slice(emoji[0].length) : row.label
      return <button key={row.id} type="button" role="checkbox" aria-checked={row.selected} disabled={row.disabled} data-pick-row="" onClick={() => onToggle(row.id)} className="k-row cv-pick-row">
        <span className="k-emo" aria-hidden="true">{emoji?.[1]}</span>
        <span className="k-txt"><b>{name}</b>{row.description ? <small>{row.description}</small> : null}</span>
        <span className={`k-check${row.selected ? ' k-on' : ''}`} aria-hidden="true"><i><Check size={16} strokeWidth={3.2} /></i></span>
      </button>
    })}
  </fieldset>
}
