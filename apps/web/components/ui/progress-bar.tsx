import type { CSSProperties } from 'react'
import type { ProgressBarProps } from '@orbit/shared/contracts/display'

export function ProgressBar({ value = 0, max = 100, label }: Readonly<ProgressBarProps>) {
  const safeMax = max > 0 ? max : 100
  const clampedValue = Math.min(safeMax, Math.max(0, value))
  const ratio = clampedValue / safeMax
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={safeMax} aria-valuenow={clampedValue} aria-label={label} className="k-track" data-complete={ratio === 1 || undefined}>
      <i style={{ '--go': ratio } as CSSProperties} />
    </div>
  )
}
