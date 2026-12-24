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
import { SPACING, APPLE_SIGN_IN_BUTTON, SIGN_IN_TITLE_SIZE, ICON_ACTION_START_HANG, BUTTON_SIZES, TOUCH_TARGET_MIN, SIGN_IN_BUTTON_HEIGHT, SMALL_PILL_VISIBLE_MIN, signInButtonSpec, signInLeadHeight, type ButtonVariant, type SignInButtonSpec } from '@orbit/shared/theme'
import { brandThemeOf, createTokensV2, radius, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { ThemedMotionPressable } from './motion-pressable'
import { SkeletonFace } from './skeleton'
import { OrbitMascot } from './orbit-mascot'
import { useOrbitReadMotionAllowed } from './orbit-read-motion'
import { ThemedText, type TextFit, type ControlTextTone } from './text'

const SMALL_PILL_HIT_PADDING = (TOUCH_TARGET_MIN - SMALL_PILL_VISIBLE_MIN) / 2

const TONES: Record<ButtonVariant, ControlTextTone> = { primary: 'fgOnPrimary', ink: 'bg', secondary: 'fg1', ghost: 'fg2', destructive: 'statusBadText', caution: 'statusOverdueText' }
const LABEL_SIZES = { sm: 'value', md: 'base' } as const

function buttonTone(variant: ButtonVariant, iconOnly: boolean, quiet: boolean, waiting: boolean, apple: boolean): ControlTextTone {
  if (apple && !waiting) return 'appleInk'
  if (waiting || (iconOnly && variant === 'ghost' && !quiet)) return 'fg1'
  return TONES[variant]
}

function waitsOnSkeletonFace(loading: boolean, apple: boolean, iconBusy: boolean): boolean {
  return loading && !apple && !iconBusy
}

export const WAITING_FACE: ViewStyle = { backgroundColor: 'transparent', borderColor: 'transparent' }

function faceStyle(variant: ButtonVariant, tokens: AppTokensV2, pressed: boolean, brand: ButtonProps['brand'], brandFill: string | undefined): ViewStyle {
  if (brandFill) return { backgroundColor: brandFill }
  if (brand) return { backgroundColor: 'transparent', borderColor: tokens.borderControl }
  if (variant === 'ink') return { backgroundColor: tokens.fg1 }
  return { backgroundColor: variant !== 'primary' ? 'transparent' : pressed ? tokens.primaryPressed : tokens.primary }
}

interface PillBoxInput {
  readonly sizeSpec: (typeof BUTTON_SIZES)[keyof typeof BUTTON_SIZES]
  readonly iconOnly: boolean | undefined
  readonly minimumHeight: number | undefined
  readonly edge: 'start' | undefined
  readonly plain: boolean
  readonly hasLeadingIcon: boolean
  readonly signIn: boolean
  readonly ringWidth: number
}

function pillBoxStyle({ sizeSpec, iconOnly, minimumHeight, edge, plain, hasLeadingIcon, signIn, ringWidth }: PillBoxInput): ViewStyle {
  if (iconOnly) return iconOnlyStyle(minimumHeight ?? Math.max(sizeSpec.height, SMALL_PILL_VISIBLE_MIN), edge)
  const side = plain ? 0 : sizeSpec.paddingX
  return {
    minHeight: Math.max(minimumHeight ?? 0, signIn ? 0 : sizeSpec.height, SMALL_PILL_VISIBLE_MIN),
    borderRadius: plain ? 8 : radius.full,
    borderWidth: ringWidth,
    paddingVertical: SPACING.s4 - ringWidth,
    paddingHorizontal: side - ringWidth,
    paddingStart: (hasLeadingIcon && !plain ? side - 2 : side) - ringWidth,
    gap: sizeSpec.gap,
  }
}

function iconOnlyHitPadding(iconOnly: boolean | undefined, minimumHeight: number | undefined): number {
  return iconOnly && minimumHeight !== undefined ? (TOUCH_TARGET_MIN - minimumHeight) / 2 : SMALL_PILL_HIT_PADDING
}

function buttonFocusStyle(outlineColor: string, plain: boolean): ViewStyle {
  return { outlineWidth: 2, outlineStyle: 'solid', outlineColor, outlineOffset: plain ? 2 : -2 }
}

type NativeButtonProps = Readonly<ButtonProps & { retainLeadingIcon?: boolean } & Omit<PressableProps, 'children' | 'onFocus' | 'onBlur' | 'style'> & { style?: never; ref?: Ref<View>; buttonRef?: Ref<View>; accessibilityRole?: 'button' | 'link'; quiet?: boolean; borderless?: boolean; expanded?: boolean; onFocus?: () => void; onBlur?: () => void; onHoverIn?: () => void; onHoverOut?: () => void }>

export function Button(props: NativeButtonProps) {
  const { currentScheme, currentTheme } = useAppTheme()
  return <ThemedButton {...props} tokens={createTokensV2(currentScheme, currentTheme)} themeMode={brandThemeOf(currentTheme)} />
}

export function ThemedButton({
  tokens,
  themeMode = 'dark',
  buttonRef,
  ref,
  onPress,
  minimumHeight,
  expanded,
  elevated: _elevated,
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
  matchedWidth: _matchedWidth,
  label,
  leadingIcon,
  retainLeadingIcon = false,
  brand,
  signInAction,
  hint,
  accessibilityRole = 'button',
  quiet = false,
  borderless: _borderless,
  formId: _formId,
  edge,
  style: _style,
  ...pressableProps
}: NativeButtonProps & { tokens: AppTokensV2; themeMode?: ThemeMode }) {
  const composedRef = useComposedRefs(ref, buttonRef)
  const size = useContext(ActionRowContext) ? 'sm' : requestedSize
  const sizeSpec = BUTTON_SIZES[size]
  const nativelyDisabled = disabled || (loading && !focusableWhenLoading)
  const [focused, setFocused] = useState(false)

  const signIn = signInButtonSpec(brand, signInAction)
  const appleColors = brand === 'apple' ? APPLE_SIGN_IN_BUTTON.colors[themeMode] : null
  const readMotionAllowed = useOrbitReadMotionAllowed()
  const iconBusy = loading && loadingFace === 'icon' && readMotionAllowed
  const skeletonWaiting = waitsOnSkeletonFace(loading, appleColors !== null, iconBusy)
  const tone = buttonTone(variant, iconOnly === true, quiet, skeletonWaiting, appleColors !== null)
  const textColor = tone === 'appleInk' ? appleColors!.ink : tokens[tone]
  const leadingGlyph = buttonLeadingGlyph(leadingIcon, textColor)

  const outlineWidth = brand && brand !== 'apple' ? 1.5 : 0
  const plain = variant !== 'primary' && variant !== 'ink' && !brand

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
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      disabled={nativelyDisabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={iconOnly ? label : accessibleName}
      accessibilityHint={hint}
      accessibilityState={{ ...pressableProps.accessibilityState, disabled: nativelyDisabled, busy: loading, ...(expanded === undefined ? {} : { expanded }) }}
      testID={`button-${variant}-${size}`}
      style={({ pressed }) => [
        styles.base,
        retainLeadingIcon ? { maxWidth: '100%' } : null,
        pillBoxStyle({ sizeSpec, iconOnly, minimumHeight, edge, plain, hasLeadingIcon: Boolean(leadingIcon), signIn: signIn !== null, ringWidth: outlineWidth }),
        signIn ? signInPillStyle(signIn) : null,
        skeletonWaiting ? WAITING_FACE : faceStyle(variant, tokens, pressed && !disabled && !iconBusy, brand, appleColors?.fill),
        focused ? buttonFocusStyle(appleColors?.ink ?? tokens.fg1, plain && !iconOnly) : null,
        nativelyDisabled && !skeletonWaiting && !iconBusy ? styles.disabled : null,
      ]}
    >
      <ButtonContents tokens={tokens} themeMode={themeMode} skeletonWaiting={skeletonWaiting} retainLeadingIcon={retainLeadingIcon} iconOnly={iconOnly} leadingGlyph={leadingGlyph} textColor={textColor}
        signIn={signIn} outlineWidth={outlineWidth} tone={tone} size={LABEL_SIZES[size]}>{children}</ButtonContents>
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
  return <View style={{ height: signInLeadHeight(signIn, outlineWidth), alignSelf: 'stretch', justifyContent: 'center' }}>{children}</View>
}

function labelFit(retainLeadingIcon: boolean, fontScale: number): TextFit {
  return retainLeadingIcon && fontScale > 1.3 ? 'prose' : 'label'
}

function ButtonContents({ tokens, themeMode, skeletonWaiting, retainLeadingIcon, iconOnly, leadingGlyph, children, textColor, signIn, outlineWidth, tone, size }: Readonly<Pick<ButtonProps, 'children' | 'iconOnly'> & {
  tokens: AppTokensV2; themeMode: ThemeMode; skeletonWaiting: boolean; retainLeadingIcon: boolean; leadingGlyph: React.ReactNode; textColor: string; signIn: SignInButtonSpec | null; outlineWidth: number; tone: ControlTextTone; size: 'value' | 'base'
}>) {
  const { fontScale } = useWindowDimensions()
  const iconColor = isValidElement<{ color?: string }>(children) ? children.props.color : undefined
  const lead = iconOnly ? buttonLeadingGlyph(children, iconColor ?? textColor) : leadingGlyph
  return <>
      {skeletonWaiting ? <SkeletonFace tokens={tokens} /> : null}
      {signIn && lead ? <ButtonLead signIn={signIn} outlineWidth={outlineWidth}>{lead}</ButtonLead> : lead}
      {iconOnly ? null : (
        signIn
          ? <NativeText numberOfLines={fontScale <= 1.15 ? 1 : undefined} adjustsFontSizeToFit={fontScale <= 1.15} minimumFontScale={0.8} style={[styles.providerTitle, { color: textColor }]}>{children}</NativeText>
          : <ThemedText emphasis tokens={tokens} themeMode={themeMode} role="body" size={size} fit={labelFit(retainLeadingIcon, fontScale)} tone={tone}>{children}</ThemedText>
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
