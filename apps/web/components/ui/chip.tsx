'use client'

import type { ReactNode } from 'react'
import { Text } from '@/components/ui/text'

interface ChipProps {
  children: ReactNode
  active?: boolean
  onClick?: () => void
  leading?: ReactNode
  ariaLabel?: string
  variant?: 'default' | 'period'
  disabled?: boolean
  whole?: boolean
  wrap?: boolean
}

/** Kit pill chip: bg-elev well with a hairline ring; active fills selection-bg
 *  with a primary ring and primary text. A wrap chip keeps a long label inside its container on more than one line.
 *  A chip with no click is read-only text with no role, press style or focus stop. */
export function Chip({
  children,
  active = false,
  onClick,
  leading,
  ariaLabel,
  variant = 'default',
  disabled = false,
  whole = false,
  wrap = false,
}: Readonly<ChipProps>) {
  const tone = active ? 'fg1' : 'fg2'
  const label = <Text role="secondary" weight={500} fit={wrap ? 'prose' : 'label'} align={wrap ? 'center' : 'start'} tone={tone}>{children}</Text>
  const className = `chip${active ? ' chip-active' : ''}${variant === 'period' ? ' chip-period' : ''}${whole ? ' w-max shrink-0 whitespace-nowrap text-clip' : ''}${wrap ? ' max-w-full shrink whitespace-normal wrap-anywhere text-center' : ''}`

  if (!onClick && !disabled) {
    return (
      <span className={`${className} cursor-default scale-none before:hidden`}>
        {leading}
        {ariaLabel ? (
          <>
            <span className="sr-only">{ariaLabel}</span>
            <span aria-hidden="true">{label}</span>
          </>
        ) : (
          label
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
      {label}
    </button>
  )
}
