'use client'

import type { CheckboxProps } from '@orbit/shared/contracts/forms'
import * as Primitive from '@radix-ui/react-checkbox'
import { Check } from '@/components/ui/icons'
import { SkeletonFace } from '@/components/ui/skeleton'

function CheckboxBox({ checked, error, loading }: Readonly<Pick<CheckboxProps, 'checked'> & { error: boolean; loading: boolean }>) {
  const filled = checked && !loading
  return (
    <span
      data-slot="checkbox-box"
      data-filled={filled ? '' : undefined}
      aria-hidden="true"
      className={`orbit-checkbox-box relative isolate grid size-[24px] shrink-0 place-items-center rounded-full ${filled ? 'bg-[var(--status-done)]' : 'bg-transparent'}`}
    >
      {loading ? <SkeletonFace /> : null}
      {error || !(checked || loading) ? (
        <svg width={24} height={24} viewBox="0 0 24 24" className="absolute inset-0" aria-hidden="true" focusable="false">
          <circle cx={12} cy={12} r={11} fill="none" stroke={error ? 'var(--status-bad-text)' : 'var(--track-empty)'} strokeWidth={2} />
        </svg>
      ) : null}
      {checked ? <Check size={16} strokeWidth={3.2} className={`relative ${loading ? 'text-[var(--fg-1)]' : 'text-[var(--bg)]'}`} /> : null}
    </span>
  )
}

export function Checkbox({
  checked,
  onChange,
  label,
  error = false,
  disabled = false,
  loading = false,
  as = 'button',
}: Readonly<CheckboxProps>) {
  const box = <CheckboxBox checked={checked} error={error} loading={loading} />

  if (as === 'span') return box

  return (
    <Primitive.Root
      checked={checked}
      aria-label={label}
      aria-busy={loading || undefined}
      aria-disabled={loading && !disabled ? true : undefined}
      disabled={disabled}
      onCheckedChange={(next) => { if (!loading) onChange(next === true) }}
      data-checked={checked ? '' : undefined}
      data-loading={loading ? '' : undefined}
      data-error={error ? '' : undefined}
      className={`orbit-press-content grid min-h-[var(--touch-min)] min-w-[var(--touch-min)] place-items-center border-0 bg-transparent p-0${loading ? '' : ' disabled:opacity-60'}`}
    >
      {box}
    </Primitive.Root>
  )
}
