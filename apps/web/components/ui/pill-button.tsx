'use client'

import { useComposedRefs } from '@radix-ui/react-compose-refs'

import Link, { type LinkProps } from 'next/link'
import { useContext, useId, type CSSProperties, type ComponentProps, type ReactNode, type Ref } from 'react'
import { actionClasses, actionStyle } from './pill-action-style'
import { ActionRowContext } from './action-row'
import type { ButtonProps } from '@orbit/shared/contracts/actions'
import { SkeletonFace } from '@/components/ui/skeleton'
import { useOrbitReadMotionAllowed } from '@/components/ui/orbit-read-motion'
import { Text } from '@/components/ui/text'
import { SIGN_IN_TITLE_SIZE, ICON_ACTION_START_HANG, BUTTON_SIZES, SIGN_IN_BUTTON_HEIGHT, signInButtonSpec, signInLeadHeight, type ButtonSize, type ButtonVariant, type SignInButtonSpec } from '@orbit/shared/theme'

const LABEL_ROLES = { sm: 'secondary', md: 'body' } as const

function buttonDescriptionIds(descriptionId: string | undefined, hintId: string, hint: string | undefined) {
  return [descriptionId, hint ? hintId : undefined].filter(Boolean).join(' ') || undefined
}

function buttonStyle(size: ButtonSize, withinRow: boolean, { minimumHeight, iconOnly, matchedWidth, leadingIcon, brand, signInAction, variant, quiet, edge }: Readonly<Pick<ButtonProps, 'minimumHeight' | 'iconOnly' | 'matchedWidth' | 'leadingIcon' | 'brand' | 'signInAction' | 'variant' | 'edge'> & { quiet: boolean }>): CSSProperties {
  const sizeSpec = BUTTON_SIZES[size]
  const signIn = signInButtonSpec(brand, signInAction)
  return {
    ...actionStyle(size, iconOnly, matchedWidth, Boolean(leadingIcon), withinRow, minimumHeight),
    height: minimumHeight === undefined ? sizeSpec.height : undefined,
    minHeight: minimumHeight,
    fontSize: minimumHeight === undefined ? sizeSpec.fontSize : `${sizeSpec.fontSize / 16}rem`,
    color: variant === 'ghost' && quiet ? 'var(--fg-2)' : undefined,
    marginInlineStart: iconOnly && edge === 'start' ? ICON_ACTION_START_HANG : undefined,
    ...(signIn ? signInPillStyle(signIn, SIGN_IN_TITLE_SIZE) : undefined),
    ...(brand === 'apple' ? APPLE_SIGN_IN_COLOURS : undefined),
  }
}

function signInPillStyle({ paddingX, paddingY, gap }: SignInButtonSpec, titleSize: number): CSSProperties {
  return {
    height: undefined,
    minHeight: SIGN_IN_BUTTON_HEIGHT,
    borderRadius: SIGN_IN_BUTTON_HEIGHT / 2,
    paddingBlock: paddingY,
    paddingInlineStart: paddingX,
    paddingInlineEnd: paddingX,
    gap,
    fontSize: `${titleSize / 16}rem`,
    whiteSpace: 'normal',
    textAlign: 'start',
  }
}

const APPLE_SIGN_IN_COLOURS: CSSProperties = {
  backgroundColor: 'var(--apple-sign-in-fill)',
  color: 'var(--apple-sign-in-ink)',
  boxShadow: 'none',
  outlineColor: 'currentColor',
}

function ButtonLead({ signIn, children }: Readonly<{ signIn: SignInButtonSpec | null; children: ReactNode }>) {
  if (!signIn) return children
  if (children === undefined || children === null) return null
  return <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0, alignItems: 'center', alignSelf: 'flex-start', height: signInLeadHeight(signIn, 0) }}>{children}</span>
}

function ButtonContent({ skeletonWaiting, iconOnly, children, leadingIcon, signIn, size }: Readonly<Pick<ButtonProps, 'iconOnly' | 'children' | 'leadingIcon'> & { skeletonWaiting: boolean; signIn: SignInButtonSpec | null; size: ButtonSize }>) {
  return <>
    {skeletonWaiting ? <SkeletonFace /> : null}
    <ButtonLead signIn={signIn}>{iconOnly ? children : leadingIcon}</ButtonLead>
    {iconOnly ? null : signIn ? <span>{children}</span> : <Text emphasis role={LABEL_ROLES[size]} fit="label" tone="inherit">{children}</Text>}
  </>
}

function waitingFace(loading: boolean, brand: ButtonProps['brand'], loadingFace: ButtonProps['loadingFace'], readMotionAllowed: boolean): boolean | 'icon' {
  if (loading && loadingFace === 'icon' && readMotionAllowed) return 'icon'
  return loading && brand !== 'apple'
}

function persistentButtonStyle(style: CSSProperties, retain: boolean): CSSProperties {
  return retain ? { ...style, maxWidth: '100%', whiteSpace: 'normal' } : style
}

/** The canonical five-variant pill action in the shared two-size geometry. */
export function Button({
  minimumHeight,
  expanded,
  controlsId,
  hasPopup,
  elevated = false,
  variant = 'primary',
  size: requestedSize = 'sm',
  onClick,
  onFocus,
  onBlur,
  onMouseEnter,
  onMouseLeave,
  disabled = false,
  loading = false,
  loadingFace,
  focusableWhenLoading = false,
  children,
  accessibleName,
  iconOnly,
  matchedWidth = false,
  label,
  leadingIcon,
  retainLeadingIcon = false,
  brand,
  signInAction,
  formId,
  descriptionId,
  hint,
  buttonRef,
  ref,
  quiet = false,
  borderless = false,
  edge,
  style: _style,
  className: _className,
  ...buttonProps
}: Readonly<ButtonProps & { retainLeadingIcon?: boolean } & Omit<ComponentProps<'button'>, 'children' | 'onClick' | 'onFocus' | 'onBlur' | 'onMouseEnter' | 'onMouseLeave' | 'color' | 'style' | 'className'> & { style?: never; className?: never; buttonRef?: Ref<HTMLButtonElement>; quiet?: boolean; borderless?: boolean; expanded?: boolean; controlsId?: string; hasPopup?: false | 'menu' | 'dialog'; onFocus?: () => void; onBlur?: () => void; onMouseEnter?: () => void; onMouseLeave?: () => void }>) {
  const composedRef = useComposedRefs(ref, buttonRef)
  const withinRow = useContext(ActionRowContext)
  const hintId = useId()
  const descriptionIds = buttonDescriptionIds(descriptionId, hintId, hint)
  const size = withinRow ? 'sm' : requestedSize
  const waiting = waitingFace(loading, brand, loadingFace, useOrbitReadMotionAllowed())
  const skeletonWaiting = waiting === true

  return (
    <><button
      {...buttonProps}
      ref={composedRef}
      type={buttonProps.type ?? (onClick ? 'button' : 'submit')}
      form={formId}
      onClick={loading ? (event) => event.preventDefault() : onClick}
      onFocus={onFocus}
      onBlur={onBlur}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      disabled={disabled || (loading && !focusableWhenLoading)}
      aria-disabled={!disabled && loading && focusableWhenLoading ? true : undefined}
      aria-busy={loading || undefined}
      aria-label={iconOnly ? label : accessibleName}
      aria-describedby={descriptionIds}
      aria-haspopup={hasPopup ?? buttonProps['aria-haspopup'] ?? (expanded === undefined ? undefined : 'dialog')}
      aria-controls={controlsId ?? buttonProps['aria-controls']}
      aria-expanded={expanded ?? buttonProps['aria-expanded']}
      data-variant={variant}
      data-size={size}
      data-loading={loading || undefined}
      data-borderless={borderless || undefined}
      className={actionClasses(variant, size, 'button', waiting, quiet, elevated, borderless)}
      style={persistentButtonStyle(buttonStyle(size, withinRow, { minimumHeight, iconOnly, matchedWidth, leadingIcon, brand, signInAction, variant, quiet, edge }), retainLeadingIcon)}
    >
      <ButtonContent size={size} skeletonWaiting={skeletonWaiting} iconOnly={iconOnly} leadingIcon={leadingIcon} signIn={signInButtonSpec(brand, signInAction)}>{children}</ButtonContent>
    </button>{hint ? <span id={hintId} hidden>{hint}</span> : null}</>
  )
}

/** Native navigation with the same visual contract as PillButton. */
export function PillLink({
  href,
  onClick,
  onNavigate,
  variant = 'primary',
  size: requestedSize = 'sm',
  children,
  accessibleName,
}: Readonly<{
  href: LinkProps['href']
  onClick?: () => void
  onNavigate?: LinkProps['onNavigate']
  variant?: ButtonVariant
  size?: ButtonSize
  children: string
  accessibleName?: string
}>) {
  const withinRow = useContext(ActionRowContext)
  const size = withinRow ? 'sm' : requestedSize
  return (
    <Link
      href={href}
      onClick={onClick}
      onNavigate={onNavigate}
      aria-label={accessibleName}
      data-variant={variant}
      data-size={size}
      className={actionClasses(variant, size, 'link')}
      style={actionStyle(size, false, false, false, withinRow)}
    >
      <Text emphasis role={LABEL_ROLES[size]} fit="label" tone="inherit">{children}</Text>
    </Link>
  )
}

export { Button as PillButton }
