import { SPACING } from '@orbit/shared/theme'
import { useState } from 'react'
import { InsetFocusPressable, SelectionRing } from '@/components/ui/inset-focus-pressable'
import { ChevronDown } from '@/components/ui/icons'
import { PersonalText } from '@/components/ui/personal-text'
import { StyleSheet, View, useWindowDimensions, type TextStyle } from 'react-native'
import type { RadioRowProps } from '@orbit/shared/contracts/lists'
import { createTokensV2, kitType, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { RadioItem } from '@/components/ui/radio-group'
import { PressTonedText, PressTonedView, usePressTint } from '@/components/motion/press-toned'
import type { SharedValue } from 'react-native-reanimated'

const ROW_INDENTS = [SPACING.s16, SPACING.s24, SPACING.s32, SPACING.s48, SPACING.s64, SPACING.s96] as const

/** Kit Radio glyph (visual only) — for rows that manage their own press target. */
export function RadioGlyph({
  selected,
  size,
  tokens,
  press,
}: Readonly<{ selected: boolean; size: number; tokens: AppTokensV2; press?: SharedValue<boolean> }>) {
  return (
    <PressTonedView
      press={press}
      restStyle={selected ? {} : { borderColor: tokens.trackEmpty }}
      pressedStyle={selected ? {} : { borderColor: tokens.fg3 }}
      data-slot="list-row-trailing"
      style={[
        styles.glyph,
        { width: size, height: size },
        selected ? { backgroundColor: tokens.primary } : { borderWidth: 2 },
      ]}
    >
      {selected ? (
        <View
          style={{
            width: Math.round(size * 0.375),
            height: Math.round(size * 0.375),
            borderRadius: 999,
            backgroundColor: tokens.fgOnPrimary,
          }}
        />
      ) : null}
    </PressTonedView>
  )
}

function RadioTitle({ press, personal, proposed, expanded, tone, color, wrappingStyle, tokens, children }: Readonly<{ press: SharedValue<boolean> | undefined; personal: boolean; proposed: boolean; expanded: boolean; tone: 'fg1' | 'fg2' | 'fg3'; color: string; wrappingStyle: TextStyle | null; tokens: AppTokensV2; children: string }>) {
  const tint = usePressTint(press, tokens[tone], proposed ? tokens.fg2 : tokens[tone])
  return personal
    ? <PersonalText data-slot="list-row-title" expanded={expanded} size="base" weight={400} leading="readable" tone={tone} pressTint={tint}>{children}</PersonalText>
    : <PressTonedText press={press} downColor={proposed ? tokens.fg2 : undefined} data-slot="list-row-title" style={[styles.label, { color }, wrappingStyle]}>{children}</PressTonedText>
}

export function RadioRow({ label, selection, hideMeta, wrapLabel, textMode, description, selected = false, onSelect, onFocus, onBlur, leading, depth = 0, meta, tag, disabled = false, busy = false, reason, proposed = false }: Readonly<RadioRowProps>) {
  const { fontScale } = useWindowDimensions()
  const blocked = disabled || busy
  const [disclosed, setDisclosed] = useState(false)
  const { currentScheme, currentTheme } = useAppTheme()
  const themeTokens = createTokensV2(currentScheme, currentTheme)
  const tokens = proposed ? { ...themeTokens, primary: themeTokens.fg3, selectionBg: themeTokens.bgWell } : themeTokens
  const wrappingStyle = wrapLabel ? { lineHeight: 22.4 } : null
  const controlMinHeight = wrapLabel ? 22.4 * fontScale : undefined
  const supportingReason = Boolean(blocked && textMode === 'personal' && reason)
  const content = (press?: SharedValue<boolean>) => {
    const labelColor = selection && !selected ? tokens.fg2 : tokens.fg1
    const secondaryTone = selected && !proposed ? 'fg2' as const : 'fg3' as const
    const secondaryColor = tokens[secondaryTone]
    const personalTone = proposed ? secondaryTone : 'fg1' as const
    const optionColor = proposed ? secondaryColor : labelColor
    const title = <>
        {leading ? <View data-slot="list-row-icon" style={styles.leading}>{leading}</View> : null}
        <View style={[styles.textBlock, radioTextBlockStyle(wrapLabel)]}>
          <RadioTitle press={press} personal={textMode === 'personal'} proposed={proposed} expanded={disabled ? disclosed : selected} tone={personalTone} color={optionColor} wrappingStyle={wrappingStyle} tokens={tokens}>{label}</RadioTitle>
          {description ? <PressTonedText press={press} downColor={tokens.fg2} style={[styles.description, { color: secondaryColor }]}>{description}</PressTonedText> : null}
          {!supportingReason && blocked && reason ? <PressTonedText press={press} downColor={tokens.fg2} style={[styles.reason, { color: secondaryColor }]}>{reason}</PressTonedText> : null}
        </View>
      </>
    const metadata = <RadioRowMetadata meta={meta} hideMeta={hideMeta} tag={tag} press={press} secondaryColor={secondaryColor} downColor={tokens.fg2} supportingReason={supportingReason} />
    const glyph = <View data-slot="radio-row-control" style={{ justifyContent: 'center', minHeight: controlMinHeight }}>
      <RadioGlyph selected={selected} size={24} tokens={tokens} press={press} />
    </View>
    const children = supportingReason ? <View style={{ flex: 1, minWidth: 0, gap: SPACING.s8 }}>
      <View style={{ minHeight: 48, flexDirection: 'row', minWidth: 0, alignItems: 'flex-start', gap: SPACING.s12 }}>{title}{glyph}</View>
      {metadata}
      <PressTonedText press={press} downColor={tokens.fg2} style={[styles.reason, { color: secondaryColor }]}>{reason}</PressTonedText>
    </View> : <>{title}{metadata}{glyph}</>
    return wrapLabel ? <View style={styles.wrappedContent}>{children}</View> : children
  }
  const rowStyle = [
    styles.row,
    {
      alignItems: 'center' as const,
      paddingLeft: ROW_INDENTS[Math.min(5, Math.max(0, Math.trunc(depth)))],
      backgroundColor: selected ? tokens.selectionBg : 'transparent',
      opacity: rowOpacity(blocked, disabled && selected),
    },
  ]
  const accessibilityLabel = [label, description, meta, tag, blocked ? reason : null]
    .filter(Boolean).join(', ')

  return disabled ? (
    <View style={{ flexDirection: 'row', minWidth: 0, alignItems: 'center' }}><View data-slot="list-row-body" focusable={false} accessibilityRole="radio" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked: selected, disabled: true }} style={[rowStyle, { flex: 1, minWidth: 0 }]}><SelectionRing shape={styles.row} width={1.5} color={tokens.primary} shown={selected} reducedMotion />{content()}</View>{textMode === 'personal' ? <InsetFocusPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: disclosed }} onPress={() => setDisclosed(!disclosed)} style={({ pressed }) => ({ minHeight: 48, minWidth: 48, ...(supportingReason && { alignSelf: 'flex-start' as const }), padding: SPACING.s8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, overflow: 'hidden', backgroundColor: pressed ? tokens.bgHover : 'transparent' })}><ChevronDown accessible={false} color={tokens.fg2} size={20} strokeWidth={2} style={disclosed ? { transform: [{ rotate: '180deg' }] } : undefined} /></InsetFocusPressable> : null}</View>
  ) : (
    <RadioItem selected={selected} onSelect={onSelect} disabled={disabled} busy={busy}><MotionPressable focusInset selectionRingWidth={1.5} selectionRingColor={tokens.primary} static={blocked}
      data-slot="list-row-body"
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={busy ? { checked: selected, disabled: true } : { checked: selected }}
      focusable
      disabled={false}
      onFocus={onFocus}
      onBlur={onBlur}
      style={({ pressed }) => [
        ...rowStyle,
        pressed && !blocked ? { backgroundColor: tokens.bgHover } : null,
      ]}
    >{({ press }) => content(press)}</MotionPressable></RadioItem>
  )
}

function rowOpacity(blocked: boolean, answerInForce: boolean) {
  return blocked && !answerInForce ? 0.5 : 1
}

function RadioRowMetadata({ meta, hideMeta, tag, press, secondaryColor, downColor, supportingReason }: Readonly<Pick<RadioRowProps, 'meta' | 'hideMeta' | 'tag'> & { press: SharedValue<boolean> | undefined; secondaryColor: string; downColor: string; supportingReason: boolean }>) {
  if ((!meta || hideMeta) && !tag) return null
  const metadata = <>
    {meta && !hideMeta ? <PressTonedText press={press} downColor={downColor} style={[styles.meta, { color: secondaryColor }]}>{meta}</PressTonedText> : null}
    {tag ? <PressTonedText press={press} downColor={downColor} style={[styles.tag, { color: secondaryColor }]}>{tag}</PressTonedText> : null}
  </>
  return supportingReason ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', minWidth: 0, alignItems: 'center', gap: SPACING.s12 }}>{metadata}</View> : metadata
}

const styles = StyleSheet.create({
  glyph: {
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  row: { minHeight: 52, paddingRight: SPACING.s16, paddingVertical: SPACING.s8, borderRadius: 12, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 12 },
  leading: { width: 30, height: 30, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  textBlock: { flex: 1, minWidth: 0, gap: 4 },
  wrappedContent: { width: '100%', minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.s12 },
  label: { fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 20.8 },
  description: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 19.6 },
  reason: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 16.8 },
  meta: { fontFamily: 'Geist_400Regular', fontSize: 12, fontVariant: ['tabular-nums'], flexShrink: 0 },
  tag: { ...kitType.note, flexShrink: 0 },
})

function radioTextBlockStyle(wrapLabel: boolean | undefined) {
  return wrapLabel ? { minHeight: 24, justifyContent: 'center' as const } : undefined
}
