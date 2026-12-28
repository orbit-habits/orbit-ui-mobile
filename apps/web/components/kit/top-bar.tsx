'use client'

import type { FlowTopProps, TopBarProps } from '@orbit/shared/contracts/kit'
import { ArrowLeft, X } from '@/components/ui/icons'

export function TopBar({ onBack, backLabel, onClose, closeLabel, views, title, name, tools }: Readonly<TopBarProps>) {
  return (
    <header className="k-top" data-back={onBack || onClose ? true : undefined}>
      {onBack ? <button type="button" className="k-ib" aria-label={backLabel} onClick={onBack}><ArrowLeft size={20} strokeWidth={2} aria-hidden="true" /></button> : null}
      {onClose ? <button type="button" className="k-ib" aria-label={closeLabel} onClick={onClose}><X size={20} strokeWidth={2} aria-hidden="true" /></button> : null}
      {views ? <div className="k-top-views">{views}</div> : title ? <b className="k-top-title" data-fit="label" aria-live="polite">{title}</b> : name ?? <span className="k-gap" />}
      {tools}
    </header>
  )
}

export function FlowTop({ position, total, progressLabel, onBack, backLabel, onClose, closeLabel }: Readonly<FlowTopProps>) {
  return (
    <header className="k-top">
      {onBack ? <button type="button" className="k-ib" aria-label={backLabel} onClick={onBack}><ArrowLeft size={20} strokeWidth={2} aria-hidden="true" /></button> : <span className="k-ib" />}
      <div className="k-steps" role="progressbar" aria-label={progressLabel} aria-valuemin={1} aria-valuemax={total} aria-valuenow={position} aria-valuetext={progressLabel}>
        {total > 1 ? Array.from({ length: total }, (_, index) => <i key={index} className={index === position - 1 ? 'k-on k-at' : index < position ? 'k-on' : undefined} />) : null}
      </div>
      {onClose ? <button type="button" className="k-ib" aria-label={closeLabel} onClick={onClose}><X size={20} strokeWidth={2} aria-hidden="true" /></button> : <span className="k-ib" />}
    </header>
  )
}
