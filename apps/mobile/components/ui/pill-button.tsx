import { useComposedRefs } from '@rn-primitives/hooks'
import { cloneElement, isValidElement, useContext, useState, type Ref } from 'react'
import { ActionRowContext } from './action-row'
import type { ButtonProps } from '@orbit/shared/contracts/actions'
import {
  StyleSheet,
  Text as NativeText,
  type ViewStyle,
  type PressableProps,
  View,
  useWindowDimensions,
} from 'react-native'
import type { ThemeMode } from '@orbit/shared/types/profile'
import { SPACING, APPLE_SIGN_IN_BUTTON, SIGN_IN_TITLE_SIZE, ICON_ACTION_START_HANG, BUTTON_SIZES, MATCHED_PILL_WIDTH, TOUCH_TARGET_MIN, SIGN_IN_BUTTON_HEIGHT, SMALL_PILL_VISIBLE_MIN, signInButtonSpec, signInLeadHeight, type ButtonVariant, type SignInButtonSpec } from '@orbit/shared/theme'
import { createTokensV2, mixHex, radius, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { ThemedMotionPressable } from './motion-pressable'
import { SkeletonFace } from './skeleton'
import { OrbitMascot } from './orbit-mascot'
import { useOrbitReadMotionAllowed } from './orbit-read-motion'
import { ThemedText, type TextFit, type ControlTextTone } from './text'

const SMALL_PILL_HIT_PADDING = (TOUCH_TARGET_MIN - SMALL_PILL_VISIBLE_MIN) / 2

const FILL_TONES: Record<ButtonVariant, ControlTextTone> = { primary: 'fgOnPrimary', secondary: 'bg', ghost: 'fg1', destructive: 'fgOnBad', caution: 'fgOnOverdue' }
const LABEL_ROLES = { sm: 'secondary', md: 'body' } as const

function buttonTone(variant: ButtonVariant, quiet: boolean, waiting: boolean, apple: boolean): ControlTextTone {
  if (apple && !waiting) return 'appleInk'
  if (variant === 'ghost' && quiet) return 'fg2'
  return waiting ? 'fg1' : FILL_TONES[variant]
}

export function waitingTextColor(tokens: AppTokensV2, variant: ButtonVariant, quiet: boolean): string {
  return variant === 'ghost' && quiet ? tokens.fg2 : tokens.fg1
}

function waitsOnSkeletonFace(loading: boolean, apple: boolean, iconBusy: boolean): boolean {
  return loading && !apple && !iconBusy
}

export function waitingFaceStyle(variant: ButtonVariant, ghostBorderWidth: number): ViewStyle {
  return { backgroundColor: 'transparent', borderWidth: variant === 'ghost' ? ghostBorderWidth : 0, borderColor: 'transparent' }
}

interface VariantFaceInput {
  readonly variant: ButtonVariant
  readonly tokens: AppTokensV2
  readonly pressed: boolean
  readonly hovered: boolean
  readonly elevated: boolean
  readonly quiet: boolean
  readonly ghostBorderWidth: number
  readonly brandFill: string | undefined
}

function variantFaceStyle({ variant, tokens, pressed, hovered, elevated, quiet, ghostBorderWidth, brandFill }: VariantFaceInput): ViewStyle {
  if (brandFill) return { backgroundColor: brandFill }
  switch (variant) {
    case 'secondary':
      return { backgroundColor: pressed ? mixHex(tokens.fg1, tokens.bg, 0.1) : tokens.fg1 }
    case 'ghost':
      return { backgroundColor: pressed || hovered ? ghostActiveFill(tokens, elevated, quiet) : ghostRestFill(tokens, elevated), borderWidth: ghostBorderWidth, borderColor: tokens.hairlineStrong }
    case 'destructive':
      return { backgroundColor: pressed ? mixHex(tokens.statusBad, tokens.fg1, 0.15) : tokens.statusBad }
    case 'caution':
      return { backgroundColor: pressed ? mixHex(tokens.statusOverdue, '#000000', 0.15) : tokens.statusOverdue }
    default:
      return { backgroundColor: pressed ? tokens.primaryPressed : tokens.primary }
  }
}

function ghostRestFill(tokens: AppTokensV2, elevated: boolean): string {
  return elevated ? tokens.bgElev : 'transparent'
}

function ghostActiveFill(tokens: AppTokensV2, elevated: boolean, quiet: boolean): string {
  if (elevated) return tokens.bgElevHover
  return quiet ? tokens.bgHoverOpaque : tokens.bgHover
}

interface PillBoxInput {
  readonly sizeSpec: (typeof BUTTON_SIZES)[keyof typeof BUTTON_SIZES]
  readonly iconOnly: boolean | undefined
  readonly minimumHeight: number | undefined
  readonly edge: 'start' | undefined
  readonly matchedWidth: boolean
  readonly hasLeadingIcon: boolean
  readonly signIn: boolean
  readonly ringWidth: number
}

function pillBoxStyle({ sizeSpec, iconOnly, minimumHeight, edge, matchedWidth, hasLeadingIcon, signIn, ringWidth }: PillBoxInput): ViewStyle {
  if (iconOnly) return iconOnlyStyle(minimumHeight ?? Math.max(sizeSpec.height, SMALL_PILL_VISIBLE_MIN), edge)
  return {
    height: minimumHeight === undefined && !signIn ? Math.max(sizeSpec.height, SMALL_PILL_VISIBLE_MIN) : undefined,
    minHeight: Math.max(minimumHeight ?? 0, SMALL_PILL_VISIBLE_MIN),
    width: matchedWidth ? MATCHED_PILL_WIDTH : undefined,
    paddingVertical: SPACING.s4 - ringWidth,
    paddingHorizontal: sizeSpec.paddingX - ringWidth,
    paddingStart: (hasLeadingIcon ? sizeSpec.paddingX - 2 : sizeSpec.paddingX) - ringWidth,
    gap: sizeSpec.gap,
  }
}

function iconOnlyHitPadding(iconOnly: boolean | undefined, minimumHeight: number | undefined): number {
  return iconOnly && minimumHeight !== undefined ? (TOUCH_TARGET_MIN - minimumHeight) / 2 : SMALL_PILL_HIT_PADDING
}

function buttonFocusStyle(variant: ButtonVariant, outlineColor: string): ViewStyle {
  return {
    outlineWidth: 2,
    outlineStyle: 'solid',
    outlineColor,
    outlineOffset: -2,
    ...(variant === 'ghost' ? { borderColor: 'transparent' } : null),
  }
}

function ghostOutlineWidth(variant: ButtonVariant, brand: ButtonProps['brand'], borderless: boolean) {
  return variant === 'ghost' && brand !== 'apple' && !borderless ? 1.5 : 0
}

type NativeButtonProps = Readonly<ButtonProps & { retainLeadingIcon?: boolean } & Omit<PressableProps, 'children' | 'onFocus' | 'onBlur' | 'style'> & { style?: never; ref?: Ref<View>; buttonRef?: Ref<View>; accessibilityRole?: 'button' | 'link'; quiet?: boolean; borderless?: boolean; expanded?: boolean; onFocus?: () => void; onBlur?: () => void; onHoverIn?: () => void; onHoverOut?: () => void }>

export function Button(props: NativeButtonProps) {
  const { currentScheme, currentTheme } = useAppTheme()
  return <ThemedButton {...props} tokens={createTokensV2(currentScheme, currentTheme)} themeMode={currentTheme} />
}

export function ThemedButton({
  tokens,
  themeMode = 'dark',
  buttonRef,
  ref,
  onPress,
  minimumHeight,
  expanded,
  elevated = false,
  variant = 'primary',
  size: requestedSize = 'sm',
  onClick,
  onFocus,
  onBlur,
  onHoverIn,
  onHoverOut,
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
  hint,
  accessibilityRole = 'button',
  quiet = false,
  borderless = false,
  formId: _formId,
  edge,
  style: _style,
  ...pressableProps
}: NativeButtonProps & { tokens: AppTokensV2; themeMode?: ThemeMode }) {
  const composedRef = useComposedRefs(ref, buttonRef)
  const size = useContext(ActionRowContext) ? 'sm' : requestedSize
  const sizeSpec = BUTTON_SIZES[size]
  const nativelyDisabled = disabled || (loading && !focusableWhenLoading)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)

  const signIn = signInButtonSpec(brand, signInAction)
  const appleColors = brand === 'apple' ? APPLE_SIGN_IN_BUTTON.colors[themeMode] : null
  const readMotionAllowed = useOrbitReadMotionAllowed()
  const iconBusy = loading && loadingFace === 'icon' && readMotionAllowed
  const skeletonWaiting = waitsOnSkeletonFace(loading, appleColors !== null, iconBusy)
  const tone = buttonTone(variant, quiet, skeletonWaiting, appleColors !== null)
  const textColor = tone === 'appleInk' ? appleColors!.ink : tokens[tone]
  const leadingGlyph = buttonLeadingGlyph(leadingIcon, textColor)

  const outlineWidth = ghostOutlineWidth(variant, brand, borderless)

  return (
    <ThemedMotionPressable
      {...pressableProps}
      ref={composedRef}
      tokens={tokens}
      static={loading}
      hitSlop={size === 'sm' && (!iconOnly || (minimumHeight ?? 0) < TOUCH_TARGET_MIN) ? iconOnlyHitPadding(iconOnly, minimumHeight) : undefined}
      onPress={loading ? undefined : onPress ?? onClick}
      onFocus={() => { setFocused(true); onFocus?.() }}
      onBlur={() => { setFocused(false); onBlur?.() }}
      onHoverIn={() => { setHovered(true); onHoverIn?.() }}
      onHoverOut={() => { setHovered(false); onHoverOut?.() }}
      disabled={nativelyDisabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={iconOnly ? label : accessibleName}
      accessibilityHint={hint}
      accessibilityState={{ ...pressableProps.accessibilityState, disabled: nativelyDisabled, busy: loading, ...(expanded === undefined ? {} : { expanded }) }}
      testID={`button-${variant}-${size}`}
      style={({ pressed }) => [
        styles.base,
        retainLeadingIcon ? { maxWidth: '100%' } : null,
        pillBoxStyle({ sizeSpec, iconOnly, minimumHeight, edge, matchedWidth, hasLeadingIcon: Boolean(leadingIcon), signIn: signIn !== null, ringWidth: outlineWidth }),
        signIn ? signInPillStyle(signIn) : null,
        skeletonWaiting ? waitingFaceStyle(variant, outlineWidth) : variantFaceStyle({ variant, tokens, pressed: pressed && !disabled && !iconBusy, hovered: hovered && !disabled && !iconBusy, elevated, quiet, ghostBorderWidth: outlineWidth, brandFill: appleColors?.fill }),
        focused ? buttonFocusStyle(variant, appleColors?.ink ?? tokens.fg1) : null,
        nativelyDisabled && !skeletonWaiting && !iconBusy ? styles.disabled : null,
      ]}
    >
      <ButtonContents tokens={tokens} themeMode={themeMode} skeletonWaiting={skeletonWaiting} retainLeadingIcon={retainLeadingIcon} iconOnly={iconOnly} leadingGlyph={leadingGlyph} textColor={textColor}
        signIn={signIn} outlineWidth={outlineWidth} tone={tone} role={LABEL_ROLES[size]}>{children}</ButtonContents>
    </ThemedMotionPressable>
  )
}

/** Native navigation with the same visual contract as PillButton. */
export function PillLink({ onPress, children }: Readonly<{ onPress: () => void; children: string }>) {
  return <Button accessibilityRole="link" onClick={onPress}>{children}</Button>
}

function iconOnlyStyle(side: number, edge: 'start' | undefined): ViewStyle {
  return { height: side, width: side, paddingHorizontal: SPACING.s0, gap: 0, marginStart: edge === 'start' ? ICON_ACTION_START_HANG : undefined }
}

function signInPillStyle({ paddingX, paddingY, gap }: SignInButtonSpec): ViewStyle {
  return { minHeight: SIGN_IN_BUTTON_HEIGHT, borderRadius: SIGN_IN_BUTTON_HEIGHT / 2, paddingVertical: paddingY, paddingHorizontal: paddingX, paddingStart: paddingX, gap }
}

function ButtonLead({ signIn, outlineWidth, children }: Readonly<{ signIn: SignInButtonSpec; outlineWidth: number; children: React.ReactNode }>) {
  return <View style={{ height: signInLeadHeight(signIn, outlineWidth), alignSelf: 'flex-start', justifyContent: 'center' }}>{children}</View>
}

function labelFit(retainLeadingIcon: boolean, fontScale: number): TextFit {
  return retainLeadingIcon && fontScale > 1.3 ? 'prose' : 'label'
}

function ButtonContents({ tokens, themeMode, skeletonWaiting, retainLeadingIcon, iconOnly, leadingGlyph, children, textColor, signIn, outlineWidth, tone, role }: Readonly<Pick<ButtonProps, 'children' | 'iconOnly'> & {
  tokens: AppTokensV2; themeMode: ThemeMode; skeletonWaiting: boolean; retainLeadingIcon: boolean; leadingGlyph: React.ReactNode; textColor: string; signIn: SignInButtonSpec | null; outlineWidth: number; tone: ControlTextTone; role: 'secondary' | 'body'
}>) {
  const { fontScale } = useWindowDimensions()
  const iconColor = isValidElement<{ color?: string }>(children) ? children.props.color : undefined
  const lead = iconOnly ? buttonLeadingGlyph(children, iconColor ?? textColor) : leadingGlyph
  return <>
      {skeletonWaiting ? <SkeletonFace tokens={tokens} /> : null}
      {signIn && lead ? <ButtonLead signIn={signIn} outlineWidth={outlineWidth}>{lead}</ButtonLead> : lead}
      {iconOnly ? null : (
        signIn
          ? <NativeText style={[styles.providerTitle, { color: textColor }]}>{children}</NativeText>
          : <ThemedText emphasis tokens={tokens} themeMode={themeMode} role={role} fit={labelFit(retainLeadingIcon, fontScale)} tone={tone}>{children}</ThemedText>
      )}
  </>
}

const styles = StyleSheet.create({
  base: {
    minHeight: SMALL_PILL_VISIBLE_MIN,
    minWidth: SMALL_PILL_VISIBLE_MIN,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  disabled: {
    opacity: 0.4,
  },
  providerTitle: {
    fontFamily: 'Geist_500Medium',
    fontSize: SIGN_IN_TITLE_SIZE,
    flexShrink: 1,
  },
})

export { Button as PillButton }

function buttonLeadingGlyph(icon: React.ReactNode, color: string) {
  if (!isValidElement<{ color?: string }>(icon) || icon.type === OrbitMascot) return icon
  return cloneElement(icon, { color })
}
