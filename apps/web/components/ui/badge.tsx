import type { BadgeProps } from '@orbit/shared/contracts/display'

/** A neutral, static chip. Interactive controls use pill geometry instead. */
export function Badge({ variant = 'solid', children }: Readonly<BadgeProps>) {
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-[8px]"
      data-variant={variant}
      style={{
        background: variant === 'solid' ? 'var(--bg-well)' : 'transparent',
        boxShadow: variant === 'outline' ? 'inset 0 0 0 1px var(--hairline-strong)' : undefined,
        color: variant === 'solid' ? 'var(--fg-1)' : 'var(--fg-2)',
        fontFamily: 'var(--font-sans)',
        fontSize: 12,
        fontWeight: 500,
        letterSpacing: '0.06em',
        padding: "var(--orbit-space-4) var(--orbit-space-8)",
        textBox: 'trim-both cap alphabetic',
      }}
    >
      {children}
    </span>
  )
}
