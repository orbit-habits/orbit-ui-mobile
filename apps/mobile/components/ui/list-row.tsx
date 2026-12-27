import { useRowPressFeedback } from '@/hooks/use-row-feedback'
import { PersonalText } from '@/components/ui/personal-text'
import { Text, type TextLines, type TextTone } from '@/components/ui/text'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { PressScale } from '@/components/motion/press-scale'
import * as SwitchPrimitive from '@rn-primitives/switch'
import { InsetFocusPressable as Pressable } from '@/components/ui/inset-focus-pressable'
import { SIZES } from '@/components/kit/sizes'
import type { ReactNode, Ref } from 'react'
import { cloneElement, isValidElement, useState } from 'react'
import { Pressable as NativePressable, StyleSheet, View } from 'react-native'
import type { ListRowProps } from '@orbit/shared/contracts/lists'
import { ChevronDown } from '@/components/ui/icons'
import { SwitchTrack } from '@/components/ui/switch'
import { Icon } from '@/components/ui/icon'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { SkeletonFace } from '@/components/ui/skeleton'

function getDisabledStyle(disabled: boolean) {
  return disabled ? styles.disabled : null
}

function alignsFirstLine({ textMode, description, value, toggle, trailing, readOnly }: Readonly<Pick<ListRowProps, 'textMode' | 'description' | 'value' | 'toggle' | 'trailing' | 'readOnly'>>) {
  return !!toggle || (textMode === 'label' && !!(description || value || (trailing && !readOnly)))
}

function getBodyStyle(field: boolean) {
  return [styles.body, field ? styles.fieldBody : null]
}

function RowValue({ value, hidden, wrap, personal, expanded, label }: Readonly<{ value: ListRowProps['value']; hidden?: boolean; wrap: boolean; personal?: boolean; expanded?: boolean; label?: boolean }>) {
  if (!value) return null
  const accessibility = { accessibilityElementsHidden: hidden, importantForAccessibility: hidden ? 'no-hide-descendants' : 'auto' } as const
  const hiddenStyle = hidden ? { opacity: 0 } : null
  if (typeof value !== 'string') return <View {...accessibility} data-slot="list-row-value" style={[styles.trailing, hiddenStyle]}>{value}</View>
  if (personal) {
    const personalValue = <PersonalText {...accessibility} expanded={expanded} role="secondary" size="value" tone="fg3">{value}</PersonalText>
    return hidden ? <View style={hiddenStyle}>{personalValue}</View> : personalValue
  }
  return <View style={[wrap ? styles.wrappedValue : styles.value, label ? styles.labelValue : null, hiddenStyle]}><Text {...accessibility} slot="list-row-value" fit={wrap ? 'label' : 'user'} role="secondary" size="value" tone="fg3" leading="readable">{value}</Text></View>
}

function getTextBlockStyle(textMode: ListRowProps['textMode'], wrapValue: ListRowProps['wrapValue']) {
  return [styles.textBlock, wrapValue ? styles.wrappedTextBlock : textMode === 'label' ? styles.labelTextBlock : null]
}

function hasInlineControl(textMode: ListRowProps['textMode'], trailing: ReactNode, value: ListRowProps['value'], keepsInline: boolean) {
  return keepsInline && textMode === 'label' && Boolean(trailing) && !value
}

function RowTitle({ textMode, title, wrapTitle, hasDescription, hasValue, expanded, tone, onLines }: Readonly<{ textMode: ListRowProps['textMode']; title: string; wrapTitle: ListRowProps['wrapTitle']; hasDescription: boolean; hasValue: boolean; expanded: boolean | undefined; tone: TextTone; onLines: (lines: TextLines) => void }>) {
  if (textMode === 'personal') return <PersonalText onTextLayout={(event) => { const first = event.nativeEvent.lines[0]; if (first) onLines({ count: event.nativeEvent.lines.length, firstLineHeight: first.height }) }} data-slot="list-row-title" expanded={expanded} role="row" tone={tone} leading={!hasDescription && (wrapTitle || hasValue) ? 'readable' : undefined}>{title}</PersonalText>
  return <Text slot="list-row-title" fit={wrapTitle ? 'prose' : 'label'} role="row" tone={tone} leading={textMode === 'label' || (wrapTitle && !hasDescription) ? 'readable' : undefined} onLines={onLines}>{title}</Text>
}

function RowDescription({ textMode, description, wrap, expanded }: Readonly<{ textMode: ListRowProps['textMode']; description: string; wrap: boolean | undefined; expanded: boolean | undefined }>) {
  if (textMode === 'personal') return <PersonalText data-slot="list-row-description" expanded={expanded} unclamped={wrap} role="secondary" size="note" tone="fg3">{description}</PersonalText>
  return <Text slot="list-row-description" fit="prose" role="secondary" size="note" tone="fg3" leading={textMode === 'label' ? 'readable' : undefined}>{description}</Text>
}

function RowTextContent({ title, textMode, wrapTitle, description, wrapDescription, value, wrapValue, trailing, readOnly, toggle, valueHidden, titleTone, personalExpanded, valueTextMode, labelWrapped, firstLineHeight, onTitleLines }: Readonly<Pick<ListRowProps, 'title' | 'textMode' | 'wrapTitle' | 'description' | 'wrapDescription' | 'value' | 'wrapValue' | 'trailing' | 'compact' | 'readOnly' | 'toggle' | 'personalExpanded' | 'valueTextMode' | 'valueHidden'> & { titleTone: TextTone; labelWrapped: boolean; firstLineHeight: number; onTitleLines: (lines: TextLines) => void }>) {
  const keepsControlInline = !!toggle || hasInlineControl(textMode, trailing, value, readOnly === true || labelWrapped)
  const titleLine = <RowTitle textMode={textMode} title={title} wrapTitle={wrapTitle} hasDescription={!!description} hasValue={!!value} expanded={personalExpanded} tone={titleTone} onLines={onTitleLines} />
  const text = <View style={[getTextBlockStyle(textMode, wrapValue), keepsControlInline ? styles.labelControlText : null, readOnly && trailing && !value ? { flexBasis: 'auto', flexGrow: 0, flexShrink: 0 } : null, toggle ? { minHeight: 28, justifyContent: firstLineHeight ? 'flex-start' : 'center', paddingTop: Math.max(0, (28 - (firstLineHeight || 28)) / 2) } : null]}>
    {titleLine}
    {description ? <RowDescription textMode={textMode} description={description} wrap={wrapDescription} expanded={personalExpanded} /> : null}
  </View>
  const rowValue = <RowValue hidden={valueHidden} label={textMode === 'label'} personal={valueTextMode === 'personal'} expanded={personalExpanded} value={value} wrap={wrapValue === true || textMode === 'label'} />
  return arrangedRowText({ textMode, valueTextMode, wrapValue, trailing, value, description, readOnly }, text, rowValue, keepsControlInline, labelWrapped || alignsFirstLine({ textMode, description, value, toggle, trailing, readOnly }), firstLineHeight)
}

function trailingLineStyle(textMode: ListRowProps['textMode'], keepsControlInline: boolean, description: ListRowProps['description'], firstLineHeight: number) {
  if (textMode !== 'label') return null
  const minHeight = Math.max(keepsControlInline ? 26 : 24, firstLineHeight)
  return { minHeight, height: description && !keepsControlInline ? minHeight : undefined, justifyContent: 'center' as const }
}

function arrangedRowText({ textMode, valueTextMode, wrapValue, trailing, value, description, readOnly }: Readonly<Pick<ListRowProps, 'textMode' | 'valueTextMode' | 'wrapValue' | 'trailing' | 'value' | 'description' | 'readOnly'>>, text: ReactNode, rowValue: ReactNode, keepsControlInline: boolean, labelWrapped: boolean, firstLineHeight: number) {
  if (textMode === 'personal') return typeof value === 'string' && valueTextMode !== 'personal' ? <>{text}{rowValue}</> : <View style={{ flex: 1, minWidth: 0, gap: 4 }}>{text}{rowValue}</View>
  if (!wrapValue && textMode !== 'label') return <>{text}{rowValue}</>
  const trailingStyle = trailingLineStyle(textMode, keepsControlInline, description, firstLineHeight)
  return <View style={[styles.wrappedContent, textMode === 'label' ? styles.labelContent : null, keepsControlInline ? styles.labelControlContent : null, labelWrapped ? styles.firstLineContent : null]}>{text}{textMode === 'label' && value ? <View style={{ minHeight: firstLineHeight, justifyContent: 'center' }}>{rowValue}</View> : rowValue}{textMode === 'label' && trailing ? <View data-slot="list-row-trailing" style={[styles.trailing, trailingStyle, readOnly ? { flexShrink: 1, minWidth: 0 } : null]}>{trailing}</View> : null}</View>
}

function renderLeadingIcon(icon: ListRowProps['icon'], color: string) {
  if (typeof icon === 'string') return <Icon name={icon} size={20} color={color} />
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
  if (original.readOnly && !original.onClick && (original.textMode === 'personal' || original.valueTextMode === 'personal')) return { ...original, personalExpanded: true }
  return ownsDisclosure ? { ...original, accessibilityLabel: original.accessibilityLabel ?? [original.title, original.description, typeof original.value === 'string' ? original.value : undefined].filter(Boolean).join(', '), expanded: disclosed, personalExpanded: disclosed, onClick: () => setDisclosed(!disclosed), chevron: original.chevron ?? true } : original
}

function rowAccessibilityState(props: ListRowProps, busy: boolean) {
  return { ...(props.disabled || props.toggle?.pending || busy ? { disabled: true } : {}), ...(props.expanded === undefined ? {} : { expanded: props.expanded }), ...(props.toggle ? { checked: props.toggle.checked } : {}), ...(props.toggle?.pending || busy ? { busy: true } : {}) }
}

function RowFocus({ props, interaction, tokens }: Readonly<{ props: ListRowProps; interaction?: ReturnType<typeof useRowPressFeedback>; tokens?: ReturnType<typeof createTokensV2> }>) {
  if (props.action || !interaction?.state.focused || !tokens) return null
  return <FocusLine color={tokens.fg1} />
}

function FocusLine({ color }: Readonly<{ color: string }>) {
  return <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" data-slot="list-row-focus" style={[styles.focus, { outlineColor: color }]} />
}

function RowControl({ ref, props, busy, bodyStyle, interaction, tokens, children }: Readonly<{ ref?: Ref<View>; props: ListRowProps; busy: boolean; bodyStyle: ReturnType<typeof getBodyStyle>; interaction: ReturnType<typeof useRowPressFeedback>; tokens: ReturnType<typeof createTokensV2>; children: ReactNode }>) {
  const column = props.placement !== undefined
  const slot = column ? undefined : 'list-row-body'
  if (props.readOnly || (!props.onClick && !props.toggle)) return <View data-slot={slot} accessible={props.accessibilityLabel !== undefined} accessibilityLabel={props.accessibilityLabel} style={bodyStyle}>{children}</View>
  const toggle = props.toggle
  const disabled = Boolean(props.disabled || toggle?.pending)
  const control = <NativePressable data-slot={slot} ref={ref} hitSlop={props.placement === 'column' ? { left: 16, right: 16 } : undefined}
    accessibilityRole={toggle ? "switch" : "button"} accessibilityLabel={toggle ? props.accessibilityLabel ?? props.title : props.accessibilityLabel}
    accessibilityState={rowAccessibilityState(props, busy)} disabled={disabled || busy}
    onPress={toggle ? undefined : props.onClick}
    onPressIn={interaction.handlers.onPressIn} onPressOut={interaction.handlers.onPressOut} onFocus={interaction.handlers.onFocus} onBlur={interaction.handlers.onBlur} onHoverIn={interaction.handlers.onHoverIn} onHoverOut={interaction.handlers.onHoverOut}
    style={[bodyStyle, getDisabledStyle(disabled)]}>
    <RowFocus props={props} interaction={interaction} tokens={tokens} />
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
  return { minHeight: Math.max(props.toggle ? 26 : 24, firstLineHeight), justifyContent: 'center' as const }
}

function RowChevron({ disabled, tokens, lineStyle }: Readonly<{
  disabled: boolean
  tokens: ReturnType<typeof createTokensV2>
  lineStyle: ReturnType<typeof accessoryLineStyle>
}>) {
  return <View data-slot="list-row-chevron" importantForAccessibility="no-hide-descendants" style={[styles.chevron, lineStyle]}><ChevronDown size={16} color={disabled ? tokens.fg1 : tokens.fg3} strokeWidth={2} /></View>
}

function RowAction({ action, tokens, feedback }: Readonly<{ action: ListRowProps['action']; tokens: ReturnType<typeof createTokensV2>; feedback: ReturnType<typeof useRowPressFeedback> }>) {
  if (!action) return null
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} {...feedback.handlers} style={styles.action}>
      <PressScale pressed={feedback.state.pressed} disabled={false} style={styles.control}>
        <Icon name={action.icon} size={20} color={action.danger ? tokens.statusBadText : tokens.fg3} />
      </PressScale>
    </Pressable>
  )
}

/**
 * `onTitleWraps` tells a list that lays rows side by side when a label title takes a second line. `busy` marks a row
 * that waits for its own request: it keeps its word and its size, takes no press, and its face beats (`DESIGN.md`, Motion).
 */
export function ListRow({ ref, onTitleWraps, busy = false, ...original }: Readonly<ListRowProps & { ref?: Ref<View>; onTitleWraps?: (wrapped: boolean) => void; busy?: boolean }>) {
  const disclosedProps = useRowDisclosure(original)
  const props = disclosedProps.toggle ? { ...disclosedProps, textMode: 'label' as const } : disclosedProps
  const [titleLayout, setTitleLayout] = useState({ wrapped: false, height: 0 })
  const labelWrapped = props.textMode === 'label' && titleLayout.wrapped
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { icon, danger = false, action, chevron = true, disabled = false, readOnly = false } = props
  const blocked = Boolean(disabled || props.toggle?.pending || busy)
  const interaction = useRowPressFeedback(blocked)
  const actionFeedback = useRowPressFeedback()
  const rowColors = { iconColor: danger ? tokens.statusBadText : tokens.fg3 }
  const bodyStyle = getBodyStyle(props.placement === 'field')
  const rowTrailing = rowAccessory(props)
  const switchLine = accessoryLineStyle(props, labelWrapped, titleLayout.height)
  const body: ReactNode = (
    <PressScale slot="list-row-content" pressed={interaction.state.pressed} disabled={blocked} style={[styles.bodyContent, rowContentStyle(props, rowTrailing, labelWrapped)]}>
      {busy ? <View style={styles.busyFace}><SkeletonFace /></View> : null}
      {icon ? (
        <View data-slot="list-row-icon" importantForAccessibility="no-hide-descendants" style={[styles.iconSlot, switchLine]}>
          {renderLeadingIcon(icon, rowColors.iconColor)}
        </View>
      ) : null}
      <RowTextContent {...props} labelWrapped={labelWrapped} firstLineHeight={titleLayout.height} onTitleLines={({ count, firstLineHeight }) => { const wrapped = count > 1; onTitleWraps?.(wrapped); setTitleLayout((previous) => previous.wrapped === wrapped && previous.height === firstLineHeight ? previous : { wrapped, height: firstLineHeight }) }} trailing={rowTrailing} titleTone={danger ? 'statusBadText' : 'fg1'} />
      {rowTrailing && props.textMode !== 'label' ? <View data-slot="list-row-trailing" style={[styles.trailing, switchLine]}>{rowTrailing}</View> : null}
      {!readOnly && !props.toggle && props.expanded !== undefined && chevron ? <RowChevron disabled={disabled} tokens={tokens} lineStyle={switchLine} /> : null}
    </PressScale>
  )

  return (
    <View style={styles.row}>
      {action && interaction.state.focused ? <FocusLine color={tokens.fg1} /> : null}
      <RowControl ref={ref} props={props} busy={busy} bodyStyle={bodyStyle} interaction={interaction} tokens={tokens}>{body}</RowControl>
      <RowAction feedback={actionFeedback} action={action} tokens={tokens} />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: SIZES.cell.height, flexDirection: 'row', alignItems: 'stretch' },
  body: { position: 'relative', minHeight: SIZES.cell.height, paddingVertical: SIZES.cell.block, flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  fieldBody: { paddingHorizontal: SPACING.s8 },
  focus: { ...StyleSheet.absoluteFill, borderRadius: 12, outlineWidth: 2, outlineOffset: -2, outlineStyle: 'solid' },
  busyFace: { ...StyleSheet.absoluteFill, borderRadius: 12, overflow: 'hidden' },
  bodyContent: { minHeight: 24, flex: 1, minWidth: 0, gap: SIZES.cell.gap, flexDirection: 'row', alignItems: 'center' },
  action: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, marginEnd: SPACING.s8, alignSelf: 'center', flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  iconSlot: { width: 24, minHeight: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  textBlock: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  wrappedContent: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  labelContent: { minHeight: 24, alignItems: 'center' },
  firstLineContent: { alignItems: 'flex-start' },
  labelControlContent: { flexWrap: 'nowrap' },
  labelControlText: { flexBasis: 0, flexShrink: 1 },
  labelTextBlock: { flexBasis: 'auto', flexShrink: 0, maxWidth: '100%', minHeight: 24, justifyContent: 'center' },
  wrappedTextBlock: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%' },
  chevron: { width: 16, minHeight: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  value: { flexShrink: 1, maxWidth: '60%' },
  labelValue: { minHeight: 23.8, justifyContent: 'center' },
  wrappedValue: { flexShrink: 0, maxWidth: '100%' },
  trailing: { flexShrink: 0 },
  control: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, borderRadius: 999, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  disabled: { opacity: 0.5 },
})
