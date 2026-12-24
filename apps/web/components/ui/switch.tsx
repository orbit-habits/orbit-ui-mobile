'use client'

import type { SwitchProps } from '@orbit/shared/contracts/forms'
import { ListRow } from './list-row'

export function Switch({ label, checked, disabled = false, onChange }: Readonly<SwitchProps>) {
  return <ListRow title={label} disabled={disabled} toggle={{ checked, onChange }} />
}

export function SwitchTrack({ checked, pending }: Readonly<{ checked: boolean; pending?: boolean }>) {
  return <span aria-hidden="true" data-slot="switch-track" data-checked={checked ? '' : undefined} data-pending={pending ? '' : undefined} className={`k-switch${checked ? ' k-on' : ''}`}><i /></span>
}
