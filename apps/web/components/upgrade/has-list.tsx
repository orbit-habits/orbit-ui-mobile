'use client'

import { Check, X } from '@/components/ui/icons'

/** The benefits of Pro as a plain list. `off` marks what stops when Pro ends. */
export function HasList({ items, off = false, label }: Readonly<{ items: readonly string[]; off?: boolean; label: string }>) {
  return (
    <ul aria-label={label} className={`k-has${off ? ' k-off' : ''}`}>
      {items.map((item) => <li key={item}>{off ? <X className="k-i" size={16} strokeWidth={3} aria-hidden="true" /> : <Check className="k-i" size={16} strokeWidth={3} aria-hidden="true" />}<span>{item}</span></li>)}
    </ul>
  )
}
