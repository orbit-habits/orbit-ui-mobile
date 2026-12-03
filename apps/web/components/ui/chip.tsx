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
 *  with a primary ring and primary text. A chip with no click is read-only text with no role, press style or focus stop. */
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
  const className = `chip${active ? ' chip-active' : ''}${variant === 'period' ? ' chip-period' : ''}${whole ? ' w-max shrink-0 whitespace-nowrap text-clip' : ''}`

  if (!onClick && !disabled) {
    return (
      <span className={`${className} cursor-default scale-none before:hidden`}>
        {leading}
        {ariaLabel ? (
          <>
            <span className="sr-only">{ariaLabel}</span>
            <span aria-hidden="true">{children}</span>
          </>
        ) : (
          children
        )}
      </span>
    )
  }

  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={active}
      className={className}
    >
      {leading}
      {children}
    </button>
  )
}
