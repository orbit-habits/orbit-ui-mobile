'use client'

import type { ReactNode } from 'react'

interface ChipProps {
  children: ReactNode
  active?: boolean
  onClick?: () => void
  leading?: ReactNode
  ariaLabel?: string
  variant?: 'default' | 'period'
  disabled?: boolean
  whole?: boolean
}

/** Kit pill chip: bg-elev well with a hairline ring; active fills selection-bg
 *  with a primary ring and primary text. */
export function Chip({
  children,
  active = false,
  onClick,
  leading,
  ariaLabel,
  variant = 'default',
  disabled = false,
  whole = false,
}: Readonly<ChipProps>) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={active}
      className={`chip${active ? ' chip-active' : ''}${variant === 'period' ? ' chip-period' : ''}${whole ? ' w-max shrink-0 whitespace-nowrap text-clip' : ''}`}
    >
      {leading}
      {children}
    </button>
  )
}
