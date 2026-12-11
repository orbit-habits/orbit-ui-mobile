import { nestedControlFill, surfaceHighlighted, useRowFeedback } from '@/hooks/use-row-feedback'
import { usePrefersReducedMotion } from '@/lib/motion'
import { PersonalText } from '@/components/ui/personal-text'
import type { TextTone } from '@/components/ui/text'
import { INTERACTION_FILL_CLEARANCE, orbitalMotion, PADDING, SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { PRESS_SCALE_TRANSITION } from '@/components/motion/press-scale'
import * as SwitchPrimitive from '@rn-primitives/switch'
import { InsetFocusPressable as Pressable } from '@/components/ui/inset-focus-pressable'
import Animated from 'react-native-reanimated'
import type { ReactNode, Ref } from 'react'
import { cloneElement, isValidElement, useState } from 'react'
import { Pressable as NativePressable, StyleSheet, Text, View, type TextProps } from 'react-native'
import type { ListRowProps } from '@orbit/shared/contracts/lists'
import { ChevronDown, ChevronRight } from '@/components/ui/icons'
import { SwitchTrack } from '@/components/ui/switch'
import { Icon } from '@/components/ui/icon'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const AnimatedContent = Animated.createAnimatedComponent(View)
const PRESS_TRANSITION = { transition: PRESS_SCALE_TRANSITION } as const

function getDisabledStyle(disabled: boolean) {
  return disabled ? styles.disabled : null
}

function hasSupportingLine({ description, textMode, value }: Readonly<Pick<ListRowProps, 'description' | 'textMode' | 'value'>>) {
  return !!description || (textMode === 'personal' && !!value)
}

function alignsFirstLine({ textMode, description, value, toggle, trailing, readOnly }: Readonly<Pick<ListRowProps, 'textMode' | 'description' | 'value' | 'toggle' | 'trailing' | 'readOnly'>>) {
  return !!toggle || (textMode === 'label' && !!(description || value || (trailing && !readOnly)))
}

function getBodyStyle(hasDescription: boolean, column: boolean, field: boolean) {
  return [styles.body, column ? styles.columnBody : styles.insetBody, field ? styles.fieldBody : null, hasDescription ? styles.descriptionBody : null]
}

function RowValue({ value, hidden, wrap, color, tone, personal, expanded, label }: Readonly<{ value: ListRowProps['value']; hidden?: boolean; wrap: boolean; color: string; tone: TextTone; personal?: boolean; expanded?: boolean; label?: boolean }>) {
  if (!value) return null
  const accessibility = { accessibilityElementsHidden: hidden, importantForAccessibility: hidden ? 'no-hide-descendants' : 'auto' } as const
  const hiddenStyle = hidden ? { opacity: 0 } : null
  const foreground = hidden ? 'transparent' : color
  if (typeof value !== 'string') return <View {...accessibility} data-slot="list-row-value" style={[styles.trailing, hiddenStyle]}>{value}</View>
  if (personal) {
    const personalValue = <PersonalText {...accessibility} expanded={expanded} role="meta" leading="readable" tone={tone}>{value}</PersonalText>
    return hidden ? <View style={hiddenStyle}>{personalValue}</View> : personalValue
  }
  return <Text {...accessibility} data-slot="list-row-value" style={[styles.value, wrap ? styles.wrappedValue : null, label ? styles.labelValue : null, { color: foreground }]} numberOfLines={wrap ? undefined : 1}>{value}</Text>
}

function titleLineLimit(textMode: ListRowProps['textMode'], wrapTitle: ListRowProps['wrapTitle']) {
  return textMode === 'label' || wrapTitle ? undefined : 1
}

function wrappedTitleStyle(textMode: ListRowProps['textMode'], wrapTitle: ListRowProps['wrapTitle']) {
  return textMode === 'label' || wrapTitle ? styles.wrappedTitle : null
}

function getTextBlockStyle(textMode: ListRowProps['textMode'], wrapValue: ListRowProps['wrapValue']) {
  return [styles.textBlock, wrapValue ? styles.wrappedTextBlock : textMode === 'label' ? styles.labelTextBlock : null]
}

function hasInlineControl(textMode: ListRowProps['textMode'], trailing: ReactNode, value: ListRowProps['value'], keepsInline: boolean) {
  return keepsInline && textMode === 'label' && Boolean(trailing) && !value
}

function PlainRowText({ style, onTextLayout, ...props }: Readonly<TextProps>) {
  const [long, setLong] = useState(false)
  const flattened = StyleSheet.flatten(style ?? {})
  return <Text {...props} style={[style, long ? { lineHeight: Math.max(flattened.lineHeight ?? 0, (flattened.fontSize ?? 14) * 1.4) } : null]} onTextLayout={(event) => {
    setLong(event.nativeEvent.lines.length >= 2)
    onTextLayout?.(event)
  }} />
}

function RowTitle({ textMode, title, wrapTitle, hasDescription, hasValue, expanded, tone, color, onLayout }: Readonly<{ textMode: ListRowProps['textMode']; title: string; wrapTitle: ListRowProps['wrapTitle']; hasDescription: boolean; hasValue: boolean; expanded: boolean | undefined; tone: TextTone; color: string; onLayout: TextProps['onTextLayout'] }>) {
  if (textMode === 'personal') return <PersonalText onTextLayout={onLayout} data-slot="list-row-title" expanded={expanded} role="row" tone={tone} leading={!hasDescription && (wrapTitle || hasValue) ? 'readable' : undefined}>{title}</PersonalText>
  return <PlainRowText onTextLayout={onLayout} data-slot="list-row-title" numberOfLines={titleLineLimit(textMode, wrapTitle)} ellipsizeMode="tail" style={[styles.title, textMode === 'label' || !hasDescription ? wrappedTitleStyle(textMode, wrapTitle) : null, { color }]}>{title}</PlainRowText>
}

function RowDescription({ textMode, description, expanded, tone, color }: Readonly<{ textMode: ListRowProps['textMode']; description: string; expanded: boolean | undefined; tone: TextTone; color: string }>) {
  if (textMode === 'personal') return <PersonalText data-slot="list-row-description" expanded={expanded} role="row" size="sm" tone={tone}>{description}</PersonalText>
  return <PlainRowText data-slot="list-row-description" ellipsizeMode="tail" style={[styles.description, textMode === 'label' ? styles.wrappedDescription : null, { color }]}>{description}</PlainRowText>
}

function RowTextContent({ title, textMode, wrapTitle, description, value, wrapValue, trailing, readOnly, toggle, valueHidden, titleColor, valueColor, titleTone, valueTone, personalExpanded, valueTextMode, labelWrapped, firstLineHeight, onTitleLayout }: Readonly<Pick<ListRowProps, 'title' | 'textMode' | 'wrapTitle' | 'description' | 'value' | 'wrapValue' | 'trailing' | 'compact' | 'readOnly' | 'toggle' | 'personalExpanded' | 'valueTextMode' | 'valueHidden'> & { titleColor: string; valueColor: string; titleTone: TextTone; valueTone: TextTone; labelWrapped: boolean; firstLineHeight: number; onTitleLayout: TextProps['onTextLayout'] }>) {
  const keepsControlInline = !!toggle || hasInlineControl(textMode, trailing, value, readOnly === true || labelWrapped)
  const titleLine = <RowTitle textMode={textMode} title={title} wrapTitle={wrapTitle} hasDescription={!!description} hasValue={!!value} expanded={personalExpanded} tone={titleTone} color={titleColor} onLayout={onTitleLayout} />
  const text = <View style={[getTextBlockStyle(textMode, wrapValue), keepsControlInline ? styles.labelControlText : null, readOnly && trailing && !value ? { flexBasis: 'auto', flexGrow: 0, flexShrink: 0 } : null, toggle ? { minHeight: 28, justifyContent: firstLineHeight ? 'flex-start' : 'center', paddingTop: Math.max(0, (28 - (firstLineHeight || 28)) / 2) } : null]}>
    {titleLine}
    {description ? <RowDescription textMode={textMode} description={description} expanded={personalExpanded} tone={valueTone} color={valueColor} /> : null}
  </View>
  const rowValue = <RowValue hidden={valueHidden} label={textMode === 'label'} personal={valueTextMode === 'personal'} expanded={personalExpanded} value={value} wrap={wrapValue === true || textMode === 'label'} color={valueColor} tone={valueTone} />
  return arrangedRowText({ textMode, wrapValue, trailing, value, description, readOnly }, text, rowValue, keepsControlInline, labelWrapped || alignsFirstLine({ textMode, description, value, toggle, trailing, readOnly }), firstLineHeight)
}

function trailingLineStyle(textMode: ListRowProps['textMode'], keepsControlInline: boolean, description: ListRowProps['description'], firstLineHeight: number) {
  if (textMode !== 'label') return null
  const minHeight = Math.max(keepsControlInline ? 28 : 24, firstLineHeight)
  return { minHeight, height: description && !keepsControlInline ? minHeight : undefined, justifyContent: 'center' as const }
}

function arrangedRowText({ textMode, wrapValue, trailing, value, description, readOnly }: Readonly<Pick<ListRowProps, 'textMode' | 'wrapValue' | 'trailing' | 'value' | 'description' | 'readOnly'>>, text: ReactNode, rowValue: ReactNode, keepsControlInline: boolean, labelWrapped: boolean, firstLineHeight: number) {
  if (textMode === 'personal') return <View style={{ flex: 1, minWidth: 0, gap: 4 }}>{text}{rowValue}</View>
  if (!wrapValue && textMode !== 'label') return <>{text}{rowValue}</>
  const trailingStyle = trailingLineStyle(textMode, keepsControlInline, description, firstLineHeight)
  return <View style={[styles.wrappedContent, textMode === 'label' ? styles.labelContent : null, keepsControlInline ? styles.labelControlContent : null, labelWrapped ? styles.firstLineContent : null]}>{text}{textMode === 'label' && value ? <View style={{ minHeight: firstLineHeight, justifyContent: 'center' }}>{rowValue}</View> : rowValue}{textMode === 'label' && trailing ? <View data-slot="list-row-trailing" style={[styles.trailing, trailingStyle, readOnly ? { flexShrink: 1, minWidth: 0 } : null]}>{trailing}</View> : null}</View>
}

function renderLeadingIcon(icon: ListRowProps['icon'], color: string) {
  if (typeof icon === 'string') return <Icon name={icon} size={24} color={color} />
  if (isValidElement<{ color?: string }>(icon)) {
    return icon.props.color === undefined ? cloneElement(icon, { color }) : icon
  }
  return icon
}

function ownsPersonalDisclosure(original: Readonly<ListRowProps>) {
  return (original.textMode === 'personal' || original.valueTextMode === 'personal') && !original.onClick && !original.readOnly
}

function useRowDisclosure(original: Readonly<ListRowProps & { ref?: Ref<View> }>) {
  const [disclosed, setDisclosed] = useState(false)
  const ownsDisclosure = ownsPersonalDisclosure(original)
  const props = ownsDisclosure ? { ...original, accessibilityLabel: original.accessibilityLabel ?? [original.title, original.description, typeof original.value === 'string' ? original.value : undefined].filter(Boolean).join(', '), expanded: disclosed, personalExpanded: disclosed, onClick: () => setDisclosed(!disclosed), chevron: original.chevron ?? true } : original
  const ChevronIcon = ownsDisclosure ? ChevronDown : ChevronRight
  return { props, ChevronIcon }
}

function rowAccessibilityState(props: ListRowProps) {
  return { ...(props.disabled || props.toggle?.pending ? { disabled: true } : {}), ...(props.expanded === undefined ? {} : { expanded: props.expanded }), ...(props.toggle ? { checked: props.toggle.checked } : {}), ...(props.toggle?.pending ? { busy: true } : {}) }
}

function RowFill({ props, interaction, tokens }: Readonly<{ props: ListRowProps; interaction?: ReturnType<typeof useRowFeedback>; tokens?: ReturnType<typeof createTokensV2> }>) {
  const column = props.placement !== undefined
  if (props.action || (!column && !interaction)) return null
  const highlightedStyle = interaction && tokens ? { backgroundColor: interaction.highlighted ? tokens.bgHover : 'transparent', outlineWidth: interaction.focused ? 2 : 0, outlineColor: tokens.fg1, outlineOffset: -2, outlineStyle: 'solid' as const } : null
  return <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" data-slot={column ? 'list-row-body' : 'list-row-fill'} style={[column ? styles.outset : styles.insetFill, props.placement === 'field' ? styles.fieldFill : null, column && hasSupportingLine(props) ? styles.descriptionBody : null, highlightedStyle]} />
}

function RowControl({ ref, props, bodyStyle, interaction, tokens, children }: Readonly<{ ref?: Ref<View>; props: ListRowProps; bodyStyle: ReturnType<typeof getBodyStyle>; interaction: ReturnType<typeof useRowFeedback>; tokens: ReturnType<typeof createTokensV2>; children: ReactNode }>) {
  const column = props.placement !== undefined
  const slot = column ? undefined : 'list-row-body'
  if (props.readOnly || (!props.onClick && !props.toggle)) return <View data-slot={slot} style={bodyStyle}><RowFill props={props} />{children}</View>
  const toggle = props.toggle
  const disabled = Boolean(props.disabled || toggle?.pending)
  const control = <NativePressable data-slot={slot} ref={ref} hitSlop={props.placement === 'column' ? { left: 16, right: 16 } : undefined}
    accessibilityRole={toggle ? "switch" : "button"} accessibilityLabel={toggle ? props.accessibilityLabel ?? props.title : props.accessibilityLabel}
    accessibilityState={rowAccessibilityState(props)} disabled={disabled}
    onPress={toggle ? undefined : props.onClick}
    onPressIn={interaction.handlers.onPressIn} onPressOut={interaction.handlers.onPressOut} onFocus={interaction.handlers.onFocus} onBlur={interaction.handlers.onBlur} onHoverIn={interaction.handlers.onHoverIn} onHoverOut={interaction.handlers.onHoverOut}
    style={[bodyStyle, getDisabledStyle(disabled)]}>
    <RowFill props={props} interaction={interaction} tokens={tokens} />
    {children}
  </NativePressable>
  return toggle ? <SwitchPrimitive.Root asChild checked={toggle.checked} onCheckedChange={toggle.onChange} disabled={disabled}>{control}</SwitchPrimitive.Root> : control
}

function rowContentStyle(props: ListRowProps, trailing: ReactNode, labelWrapped: boolean) {
  return labelWrapped || alignsFirstLine(props) || (props.textMode !== 'label' && props.wrapTitle && trailing) ? styles.firstLineContent : null
}

function rowAccessory(props: ListRowProps) {
  return props.toggle ? <SwitchTrack checked={props.toggle.checked} pending={props.toggle.pending} /> : props.trailing
}

function accessoryLineStyle(props: ListRowProps, labelWrapped: boolean, firstLineHeight: number) {
  if (!labelWrapped && !alignsFirstLine(props)) return null
  return { minHeight: Math.max(props.toggle ? 28 : 24, firstLineHeight), justifyContent: 'center' as const }
}

function RowChevron({ ChevronIcon, disabled, tokens, lineStyle }: Readonly<{
  ChevronIcon: typeof ChevronRight
  disabled: boolean
  tokens: ReturnType<typeof createTokensV2>
  lineStyle: ReturnType<typeof accessoryLineStyle>
}>) {
  return <View data-slot="list-row-chevron" importantForAccessibility="no-hide-descendants" style={[styles.chevron, lineStyle]}><ChevronIcon size={24} color={disabled ? tokens.fg1 : tokens.fg3} strokeWidth={1.5} /></View>
}

function RowAction({ action, hasDescription, reducedMotion, tokens, feedback }: Readonly<{ action: ListRowProps['action']; hasDescription: boolean; reducedMotion: boolean; tokens: ReturnType<typeof createTokensV2>; feedback: ReturnType<typeof useRowFeedback> }>) {
  if (!action) return null
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} {...feedback.handlers} style={[styles.action, { marginVertical: hasDescription ? SPACING.s8 : SPACING.s4, marginEnd: SPACING.s16 }, { backgroundColor: nestedControlFill(feedback, tokens) }]}>
      {({ pressed }) => (
        <AnimatedContent style={[reducedMotion ? null : PRESS_TRANSITION, styles.control, pressed && !reducedMotion ? { transform: [{ scale: orbitalMotion.press.scale }] } : null]}>
          <Icon name={action.icon} size={20} color={action.danger ? tokens.statusBad : tokens.fg2} />
        </AnimatedContent>
      )}
    </Pressable>
  )
}

function useListRowFeedback(disabled: boolean) {
  const interaction = useRowFeedback(disabled)
  const actionFeedback = useRowFeedback()
  return { interaction, actionFeedback, highlighted: surfaceHighlighted(interaction.highlighted, [actionFeedback]) }
}

function listRowShellStyle(hasAction: boolean, column: boolean) {
  return [styles.row, hasAction ? { gap: INTERACTION_FILL_CLEARANCE, borderRadius: 12, marginVertical: SPACING.s4, ...(column ? { marginHorizontal: -SPACING.s8, paddingHorizontal: SPACING.s8 } : {}) } : null]
}

function RowActionFill({ action, highlighted, focused, tokens }: Readonly<{ action: ListRowProps['action']; highlighted: boolean; focused: boolean; tokens: ReturnType<typeof createTokensV2> }>) {
  if (!action) return null
  return <View pointerEvents="none" accessible={false} data-slot="list-row-fill" style={[StyleSheet.absoluteFill, { borderRadius: 12, backgroundColor: highlighted ? tokens.bgHover : 'transparent', outlineWidth: focused ? 2 : 0, outlineStyle: 'solid', outlineColor: tokens.fg1, outlineOffset: -2 }]} />
}

export function ListRow({ ref, ...original }: Readonly<ListRowProps & { ref?: Ref<View> }>) {
  const { props: disclosedProps, ChevronIcon } = useRowDisclosure(original)
  const props = disclosedProps.toggle ? { ...disclosedProps, textMode: 'label' as const } : disclosedProps
  const [titleLayout, setTitleLayout] = useState({ wrapped: false, height: 0 })
  const labelWrapped = props.textMode === 'label' && titleLayout.wrapped
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { icon, description, danger = false, action, chevron = true, disabled = false, readOnly = false } = props
  const reducedMotion = usePrefersReducedMotion()
  const { interaction, actionFeedback, highlighted } = useListRowFeedback(Boolean(disabled || props.toggle?.pending))
  const rowColors = { iconColor: danger ? tokens.statusBad : tokens.fg1 }
  const titleColor = danger ? tokens.statusBadText : tokens.fg1
  const column = props.placement !== undefined
  const bodyStyle = getBodyStyle(hasSupportingLine(props), column, props.placement === 'field')
  const rowTrailing = rowAccessory(props)
  const switchLine = accessoryLineStyle(props, labelWrapped, titleLayout.height)
  const body: ReactNode = (
    <AnimatedContent data-slot="list-row-content" style={[reducedMotion ? null : PRESS_TRANSITION, styles.bodyContent, rowContentStyle(props, rowTrailing, labelWrapped), interaction.pressed && !reducedMotion ? { transform: [{ scale: orbitalMotion.press.scale }] } : null]}>
      {icon ? (
        <View data-slot="list-row-icon" importantForAccessibility="no-hide-descendants" style={[styles.iconSlot, switchLine]}>
          {renderLeadingIcon(icon, rowColors.iconColor)}
        </View>
      ) : null}
      <RowTextContent {...props} labelWrapped={labelWrapped} firstLineHeight={titleLayout.height} onTitleLayout={(event) => { const firstLine = event.nativeEvent.lines[0]; if (firstLine) { const wrapped = event.nativeEvent.lines.length > 1; setTitleLayout((previous) => previous.wrapped === wrapped && previous.height === firstLine.height ? previous : { wrapped, height: firstLine.height }) } }} trailing={rowTrailing} titleColor={titleColor} titleTone={danger ? 'statusBadText' : 'fg1'} valueColor={highlighted ? tokens.fg2 : tokens.fg3} valueTone={highlighted ? 'fg2' : 'fg3'} />
      {rowTrailing && props.textMode !== 'label' ? <View data-slot="list-row-trailing" style={[styles.trailing, switchLine]}>{rowTrailing}</View> : null}
      {!readOnly && !props.toggle && chevron ? <RowChevron ChevronIcon={ChevronIcon} disabled={disabled} tokens={tokens} lineStyle={switchLine} /> : null}
    </AnimatedContent>
  )

  return (
    <View style={listRowShellStyle(Boolean(action), column)}>
      <RowActionFill action={action} highlighted={highlighted} focused={interaction.focused} tokens={tokens} />
      <RowControl ref={ref} props={props} bodyStyle={bodyStyle} interaction={interaction} tokens={tokens}>{body}</RowControl>
      <RowAction feedback={actionFeedback} action={action} hasDescription={Boolean(description)} reducedMotion={reducedMotion} tokens={tokens} />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'stretch' },
  body: { position: 'relative', minHeight: 52, paddingVertical: PADDING.rowBlock, flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', borderRadius: 12 },
  insetFill: { position: 'absolute', top: INTERACTION_FILL_CLEARANCE, bottom: INTERACTION_FILL_CLEARANCE, left: INTERACTION_FILL_CLEARANCE, right: INTERACTION_FILL_CLEARANCE, borderRadius: 12 },
  insetBody: { paddingHorizontal: PADDING.rowInline, overflow: 'hidden' },
  columnBody: { position: 'relative' },
  fieldBody: { paddingHorizontal: SPACING.s8 },
  fieldFill: { left: SPACING.s0, right: SPACING.s0 },
  outset: { minHeight: 52, paddingVertical: PADDING.rowBlock, position: 'absolute', top: 0, bottom: 0, left: INTERACTION_FILL_CLEARANCE - PADDING.rowInline, right: INTERACTION_FILL_CLEARANCE - PADDING.rowInline, borderRadius: 12 },
  descriptionBody: { minHeight: 68 },
  bodyContent: { minHeight: 24, flex: 1, minWidth: 0, gap: 12, flexDirection: 'row', alignItems: 'center' },
  action: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, marginStart: SPACING.s0, alignSelf: 'center', flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 999, overflow: 'hidden' },
  iconSlot: { width: 28, minHeight: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  textBlock: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, gap: 4 },
  wrappedContent: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  labelContent: { minHeight: 24, alignItems: 'center' },
  firstLineContent: { alignItems: 'flex-start' },
  labelControlContent: { flexWrap: 'nowrap' },
  labelControlText: { flexBasis: 0, flexShrink: 1 },
  labelTextBlock: { flexBasis: 'auto', flexShrink: 0, maxWidth: '100%', minHeight: 24, justifyContent: 'center' },
  wrappedTextBlock: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%' },
  title: { fontFamily: 'Geist_400Regular', fontSize: 17, lineHeight: 21.25 },
  wrappedTitle: { lineHeight: 23.8 },
  chevron: { width: 24, minHeight: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  description: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 17.5 },
  wrappedDescription: { lineHeight: 19.6 },
  value: { fontFamily: 'GeistMono_400Regular', fontSize: 12, lineHeight: 16.8, letterSpacing: 0.24, fontVariant: ['tabular-nums'], flexShrink: 1, maxWidth: '50%' },
  labelValue: { lineHeight: 23.8 },
  wrappedValue: { flexShrink: 0, maxWidth: '100%' },
  trailing: { flexShrink: 0 },
  control: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, borderRadius: 999, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  disabled: { opacity: 0.5 },
})
