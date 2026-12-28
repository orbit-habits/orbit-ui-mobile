import type { CSSProperties } from 'react'
import { SPACING, BUTTON_SIZES, TOUCH_TARGET_MIN, type ButtonSize, type ButtonVariant } from '@orbit/shared/theme'

const TEXT_VARIANTS: Readonly<Partial<Record<ButtonVariant, string>>> = {
  secondary: 'text-[var(--fg-1)]',
  ghost: 'text-[var(--fg-2)]',
  destructive: 'text-[var(--status-bad-text)]',
  caution: 'text-[var(--status-overdue-text)]',
}

const TEXT_MIN_WIDTH = 44
const FACES: Readonly<Partial<Record<ButtonVariant, string>>> = { ink: 'bg-[var(--fg-1)] text-[var(--bg)]' }
const BASE = 'orbit-pill-action press-hit-layer k-press inline-flex cursor-pointer items-center justify-center whitespace-nowrap border-0 font-medium disabled:cursor-not-allowed'
const TEXT_HOVER = 'enabled:hover:underline underline-offset-4 decoration-[1.5px]'

export const waitingFaceClasses = 'relative isolate bg-transparent text-[var(--fg-1)]'

/** `loading` is `true` while the skeleton face waits, and `'icon'` while the button's own Orbit carries the busy motion:
 *  the resting face stays, with no hover, press or disabled dimming. */
export function actionClasses(variant: ButtonVariant, size: ButtonSize, element: 'button' | 'link', loading: boolean | 'icon' = false, iconOnly = false) {
  const text = TEXT_VARIANTS[variant]
  const face = loading === true ? waitingFaceClasses : text ?? FACES[variant] ?? 'bg-[var(--primary)] text-[var(--fg-on-primary)]'
  return [
    BASE,
    face,
    text === undefined || iconOnly ? 'rounded-full' : 'rounded-[8px]',
    text !== undefined && !iconOnly && !loading ? TEXT_HOVER : undefined,
    text !== undefined && iconOnly && !loading ? 'orbit-icon-action' : undefined,
    variant === 'primary' && !loading ? 'k-primary' : undefined,
    element === 'button' && !loading ? 'disabled:opacity-40' : undefined,
    size === 'sm' ? 'touch-target' : undefined,
  ].filter(Boolean).join(' ')
}

export function actionStyle(size: ButtonSize, variant: ButtonVariant, { iconOnly = false, minimumHeight }: Readonly<{ iconOnly?: boolean; minimumHeight?: number }> = {}): CSSProperties & { '--pill-hit-padding'?: string } {
  const spec = BUTTON_SIZES[size]
  const padding = iconOnly || TEXT_VARIANTS[variant] !== undefined ? 0 : spec.paddingX
  return {
    '--pill-hit-padding': iconOnly && minimumHeight !== undefined ? `${Math.max(0, (TOUCH_TARGET_MIN - minimumHeight) / 2)}px` : undefined,
    flexShrink: 0,
    fontFamily: 'var(--font-sans)',
    height: spec.height,
    minWidth: iconOnly ? minimumHeight : TEXT_MIN_WIDTH,
    maxWidth: '100%',
    width: iconOnly ? Math.max(minimumHeight ?? spec.height, spec.height) : 'fit-content',
    paddingInline: padding,
    justifyContent: !iconOnly && TEXT_VARIANTS[variant] !== undefined ? 'flex-start' : undefined,
    paddingBlock: SPACING.s4,
    fontSize: spec.fontSize,
    gap: iconOnly ? 0 : spec.gap,
  }
}
