'use client'

import { useComposedRefs } from '@radix-ui/react-compose-refs'

import Link, { type LinkProps } from 'next/link'
import { useId, type CSSProperties, type ComponentProps, type MouseEvent, type ReactNode, type Ref } from 'react'
import { actionClasses, actionStyle } from './pill-action-style'
import type { ButtonProps } from '@orbit/shared/contracts/actions'
import { SkeletonFace } from '@/components/ui/skeleton'
import { useOrbitReadMotionAllowed } from '@/components/ui/orbit-read-motion'
import { Text } from '@/components/ui/text'
import { SIGN_IN_TITLE_SIZE, ICON_ACTION_START_HANG, BUTTON_SIZES, SIGN_IN_BUTTON_HEIGHT, signInButtonSpec, signInLeadHeight, type ButtonSize, type ButtonVariant, type SignInButtonSpec } from '@orbit/shared/theme'

const LABEL_ROLES = { sm: 'secondary', md: 'body' } as const

function buttonDescriptionIds(descriptionId: string | undefined, hintId: string, hint: string | undefined) {
  return [descriptionId, hint ? hintId : undefined].filter(Boolean).join(' ') || undefined
}

function buttonStyle(size: ButtonSize, variant: ButtonVariant, { minimumHeight, iconOnly, brand, signInAction, quiet, edge }: Readonly<Pick<ButtonProps, 'minimumHeight' | 'iconOnly' | 'brand' | 'signInAction' | 'edge'> & { quiet: boolean }>): CSSProperties {
  const sizeSpec = BUTTON_SIZES[size]
  const signIn = signInButtonSpec(brand, signInAction)
  return {
    ...actionStyle(size, variant, { iconOnly, minimumHeight }),
    height: minimumHeight === undefined ? sizeSpec.height : undefined,
    minHeight: minimumHeight,
    fontSize: minimumHeight === undefined ? sizeSpec.fontSize : `${sizeSpec.fontSize / 16}rem`,
    color: iconOnly && variant === 'ghost' && !quiet ? 'var(--fg-1)' : undefined,
    marginInlineStart: iconOnly && edge === 'start' ? ICON_ACTION_START_HANG : undefined,
    ...(signIn ? signInPillStyle(signIn, SIGN_IN_TITLE_SIZE) : undefined),
    ...(brand === 'apple' ? APPLE_SIGN_IN_COLOURS : undefined),
    ...(brand === 'google' ? { boxShadow: 'inset 0 0 0 1.5px var(--border-control)' } : undefined),
  }
}

function signInPillStyle({ paddingX, paddingY, gap }: SignInButtonSpec, titleSize: number): CSSProperties {
  return {
    height: undefined,
    minHeight: SIGN_IN_BUTTON_HEIGHT,
    width: '100%',
    justifyContent: 'center',
    borderRadius: SIGN_IN_BUTTON_HEIGHT / 2,
    paddingBlock: paddingY,
    paddingInline: paddingX,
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

/** The main button is an orange pill with the width of its word. Each other one is plain text. */
export function Button({
  minimumHeight,
  expanded,
  controlsId,
  hasPopup,
  variant = 'primary',
  size: requestedSize,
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
  matchedWidth: _matchedWidth,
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
  const hintId = useId()
  const descriptionIds = buttonDescriptionIds(descriptionId, hintId, hint)
  const size = requestedSize ?? (iconOnly ? 'sm' : 'md')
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
      data-icon-only={iconOnly || undefined}
      className={actionClasses(variant, size, 'button', waiting, iconOnly)}
      style={persistentButtonStyle(buttonStyle(size, variant, { minimumHeight, iconOnly, brand, signInAction, quiet, edge }), retainLeadingIcon)}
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
  disabled = false,
  variant = 'primary',
  size = 'md',
  children,
  accessibleName,
}: Readonly<{
  href: LinkProps['href']
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
  disabled?: boolean
  onNavigate?: LinkProps['onNavigate']
  variant?: ButtonVariant
  size?: ButtonSize
  children: string
  accessibleName?: string
}>) {
  return (
    <Link
      href={href}
      onClick={(event) => {
        if (disabled) { event.preventDefault(); return }
        onClick?.(event)
      }}
      onNavigate={onNavigate}
      aria-label={accessibleName}
      aria-disabled={disabled || undefined}
      data-variant={variant}
      data-size={size}
      className={actionClasses(variant, size, 'link')}
      style={disabled ? { ...actionStyle(size, variant), opacity: 0.4 } : actionStyle(size, variant)}
    >
      <Text emphasis role={LABEL_ROLES[size]} fit="label" tone="inherit">{children}</Text>
    </Link>
  )
}

export { Button as PillButton }
