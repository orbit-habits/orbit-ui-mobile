'use client'

import * as SwitchPrimitive from '@radix-ui/react-switch'

import { PADDING, SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { useId, useRef, useState, type ComponentProps, type MouseEventHandler, type ReactNode } from 'react'
import Link from 'next/link'
import { PersonalText } from '@/components/ui/personal-text'
import { useReadableLineHeight } from '@/components/ui/text'
import { PersonalTextAction } from '@/components/ui/personal-text-action'
import type { ListRowProps } from '@orbit/shared/contracts/lists'
import { ChevronDown, ChevronRight } from '@/components/ui/icons'
import { SwitchTrack } from '@/components/ui/switch'
import { Icon } from '@/components/ui/icon'
import { OrbitNameText } from '@/components/ui/orbit-name-text'

const ROW_TOGGLE_HEIGHT = 28
const ROW_TEXT_LINE = '1.4875rem'

type WebListRowProps = Omit<ListRowProps, 'onClick'> & {
  onClick?: MouseEventHandler<HTMLElement>
  titleTranslate?: 'no'
  personalTextInsetStart?: boolean
}

function RowChevron({ Chevron, disabled, textMode }: Readonly<Pick<WebListRowProps, 'disabled' | 'textMode'> & { Chevron: typeof ChevronRight }>) {
  return <span data-slot="list-row-chevron" className="flex shrink-0 items-center justify-center" style={{ width: 24, minHeight: textMode === 'label' ? 'max(24px, 1.4875rem)' : 24 }}><Chevron aria-hidden="true" focusable="false" size={24} color={disabled ? 'var(--fg-1)' : 'var(--fg-3)'} strokeWidth={1.5} /></span>
}

function hasSupportingLine({ description, textMode, value }: Readonly<Pick<WebListRowProps, 'description' | 'textMode' | 'value'>>) {
  return !!description || (textMode === 'personal' && !!value)
}

function alignsFirstLine({ textMode, description, value, toggle, trailing, readOnly }: Readonly<Pick<WebListRowProps, 'textMode' | 'description' | 'value' | 'toggle' | 'trailing' | 'readOnly'>>) {
  return !!toggle || (textMode === 'label' && !!(description || value || (trailing && !readOnly)))
}

function getBodyStyle(hasDescription: boolean, column: boolean, field: boolean) {
  return { '--orbit-row-toggle-height': `${ROW_TOGGLE_HEIGHT}px`, '--orbit-row-text-line': ROW_TEXT_LINE, minHeight: hasDescription ? 'var(--row-h)' : 'var(--row-h-compact)', paddingBlock: PADDING.rowBlock, ...(column ? { position: 'relative' as const, paddingInline: field ? SPACING.s8 : undefined } : { paddingInline: PADDING.rowInline }) }
}

function getActionStyle(hasDescription: boolean) {
  return { marginBlock: hasDescription ? SPACING.s8 : SPACING.s4, marginInlineEnd: SPACING.s16, marginInlineStart: SPACING.s0, alignSelf: 'center' as const }
}

function descriptionClass(textMode: WebListRowProps['textMode'], wrapTitle: WebListRowProps['wrapTitle']) {
  return wrapTitle ? 'break-words' : undefined
}

function titleLineHeight(textMode: WebListRowProps['textMode'], wrapTitle: WebListRowProps['wrapTitle'], hasDescription: boolean) {
  if (textMode === 'label') return 1.4
  if (hasDescription) return 1.25
  return wrapTitle ? 1.4 : 1.25
}

function textBlockStyle(textMode: WebListRowProps['textMode'], wrapValue: WebListRowProps['wrapValue'], inlineControl: boolean, switchRow: boolean) {
  return { gap: 4, ...(wrapValue ? { flexBasis: 'auto', flexShrink: 0, maxWidth: '100%' } : textMode === 'label' ? { flexBasis: 'var(--orbit-list-row-text-basis, auto)', flexShrink: inlineControl ? 1 : 'var(--orbit-list-row-text-shrink, 0)', maxWidth: '100%', minHeight: switchRow ? ROW_TOGGLE_HEIGHT : 24, paddingBlockStart: switchRow ? 'max(0px, (var(--orbit-row-toggle-height) - var(--orbit-row-text-line)) / 2)' : undefined, justifyContent: switchRow ? undefined : 'center' } : {}) }
}

function titleClass(textMode: WebListRowProps['textMode'], wrapTitle: boolean | undefined) {
  return textMode === 'label' || wrapTitle ? 'break-words' : 'truncate'
}

function PlainRowText({ children, style, ...props }: Readonly<Omit<ComponentProps<'span'>, 'children'> & { children: string }>) {
  const textRef = useRef<HTMLSpanElement>(null)
  const lineHeight = useReadableLineHeight(textRef, children, style)
  return <span {...props} data-row-multiline={typeof lineHeight === 'string' ? '' : undefined} ref={textRef} style={{ ...style, lineHeight }}>{props.translate === 'no' ? children : <OrbitNameText text={children} />}</span>
}

function RowTitle({ textMode, title, translate, wrapTitle, hasDescription, hasValue, expanded, flush, danger }: Readonly<{ textMode: WebListRowProps['textMode']; title: string; translate: WebListRowProps['titleTranslate']; wrapTitle: WebListRowProps['wrapTitle']; hasDescription: boolean; hasValue: boolean; expanded: boolean | undefined; flush: boolean; danger: boolean | undefined }>) {
  if (textMode === 'personal') return <PersonalText expanded={expanded} data-slot="list-row-title" translate={translate} flush={flush} role="row" tone={danger ? 'statusBadText' : 'fg1'} leading={!hasDescription && (wrapTitle || hasValue) ? 'readable' : undefined}>{title}</PersonalText>
  return <PlainRowText data-slot="list-row-title" translate={translate} className={titleClass(textMode, wrapTitle)} style={{ fontFamily: 'var(--font-sans)', fontSize: '1.0625rem', fontWeight: 400, lineHeight: titleLineHeight(textMode, wrapTitle, hasDescription), paddingInlineStart: flush ? SPACING.s0 : undefined }}>{title}</PlainRowText>
}

function RowDescription({ textMode, description, wrapTitle, expanded, flush }: Readonly<{ textMode: WebListRowProps['textMode']; description: string; wrapTitle: WebListRowProps['wrapTitle']; expanded: boolean | undefined; flush: boolean }>) {
  if (textMode === 'personal') return <span className="block min-w-0 text-[var(--orbit-list-row-secondary,var(--fg-3))]"><PersonalText expanded={expanded} data-slot="list-row-description" flush={flush} size="sm" weight={400} leading="readable">{description}</PersonalText></span>
  return <PlainRowText data-slot="list-row-description" className={descriptionClass(textMode, wrapTitle)} style={{ color: 'var(--orbit-list-row-secondary, var(--fg-3))', fontFamily: 'var(--font-sans)', fontSize: '0.875rem', lineHeight: textMode === 'label' ? 1.4 : 1.25, paddingInlineStart: flush ? SPACING.s0 : undefined }}>{description}</PlainRowText>
}

function RowText({ title, textMode, titleTranslate, wrapTitle, description, wrapValue, danger, trailing, value, readOnly, toggle, personalExpanded, personalTextInsetStart }: Readonly<Pick<WebListRowProps, 'title' | 'textMode' | 'titleTranslate' | 'wrapTitle' | 'description' | 'wrapValue' | 'danger' | 'trailing' | 'compact' | 'value' | 'readOnly' | 'toggle' | 'personalExpanded' | 'personalTextInsetStart'>>) {
  const titleColor = danger ? 'var(--status-bad-text)' : 'var(--fg-1)'
  const flush = personalTextInsetStart === false
  const titleLine = <RowTitle textMode={textMode} title={title} translate={titleTranslate} wrapTitle={wrapTitle} hasDescription={!!description} hasValue={!!value} expanded={personalExpanded} flush={flush} danger={danger} />
  return <span className="flex min-w-0 flex-1 flex-col" style={{ color: titleColor, ...textBlockStyle(textMode, wrapValue, !!toggle || (readOnly === true && !!trailing && !value), !!toggle), minWidth: readOnly && trailing && !value ? 'min-content' : undefined }}>
    {titleLine}
    {description ? <RowDescription textMode={textMode} description={description} wrapTitle={wrapTitle} expanded={personalExpanded} flush={flush} /> : null}
  </span>
}

function RowValue({ value, valueHidden, textMode, wrapValue, valueTextMode, personalExpanded }: Readonly<Pick<WebListRowProps, 'value' | 'valueHidden' | 'textMode' | 'wrapValue' | 'valueTextMode' | 'personalExpanded'>>) {
  if (!value) return null
  const visibility = valueHidden ? 'hidden' : undefined
  if (typeof value !== 'string') return <span aria-hidden={valueHidden || undefined} style={{ visibility }} className="orbit-list-row-value-line flex min-w-0 max-w-full items-center" data-slot="list-row-value">{value}</span>
  if (valueTextMode === 'personal') return <span className="t-meta block min-w-0" style={{ visibility, color: 'var(--orbit-list-row-secondary, var(--fg-3))' }}><PersonalText aria-hidden={valueHidden || undefined} expanded={personalExpanded} data-slot="list-row-value" size="xs" weight={400} leading="readable">{value}</PersonalText></span>
  const text = <span aria-hidden={valueHidden || undefined} data-slot="list-row-value" className={`t-meta shrink-0 ${textMode === 'label' ? 'min-w-0 max-w-full break-words' : wrapValue ? 'max-w-full break-words' : 'max-w-[50%] truncate'}`} style={{ visibility, color: 'var(--orbit-list-row-secondary, var(--fg-3))', lineHeight: textMode === 'label' ? 23.8 / 12 : 1.4 }}>{value}</span>
  return textMode === 'label' ? <span className="orbit-list-row-value-line flex min-w-0 max-w-full items-center">{text}</span> : text
}

function getContentStyle(textMode: WebListRowProps['textMode'], hasWrappedControl: boolean, firstLine: boolean) {
  return firstLine || (textMode !== 'label' && hasWrappedControl)
    ? { minHeight: 24, gap: 12, alignItems: 'flex-start' }
    : { minHeight: 24, gap: 12 }
}

function iconLineHeight(props: WebListRowProps) {
  if (props.toggle) return `max(${ROW_TOGGLE_HEIGHT}px, ${ROW_TEXT_LINE})`
  return props.textMode === 'label' ? 'max(24px, 1.4875rem)' : undefined
}

function trailingLineStyle(props: WebListRowProps) {
  if (props.textMode !== 'label') return undefined
  return { minHeight: props.toggle ? `max(${ROW_TOGGLE_HEIGHT}px, ${ROW_TEXT_LINE})` : ROW_TEXT_LINE, height: props.description && !props.toggle ? 'max(24px, 1.4875rem)' : undefined }
}

function RowBody(props: Readonly<WebListRowProps>) {
  const { textMode, icon, danger } = props
  const trailing = props.toggle ? <SwitchTrack checked={props.toggle.checked} pending={props.toggle.pending} /> : props.trailing
  const rowColors = { iconColor: danger ? 'var(--status-bad)' : 'var(--fg-1)' }
  const rowValue = <RowValue {...props} />
  const rowTrailing = trailing ? <span data-slot="list-row-trailing" className="flex shrink-0 items-center" style={{ ...trailingLineStyle(props), ...(props.readOnly && textMode === 'label' ? { flexShrink: 1, minWidth: 0 } : undefined) }}>{trailing}</span> : null
  return (
    <>
      {icon ? (
        <span data-slot="list-row-icon" aria-hidden="true" style={{ width: 28, minHeight: iconLineHeight(props), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: rowColors.iconColor }}>
          {typeof icon === 'string' ? <Icon name={icon} size={24} color={rowColors.iconColor} /> : icon}
        </span>
      ) : null}
      <RowTextAndValue {...props} trailing={trailing} rowValue={rowValue} rowTrailing={rowTrailing} />
      {textMode !== 'label' ? rowTrailing : null}
    </>
  )
}

function labelContentStyle(props: WebListRowProps) {
  return alignsFirstLine(props) ? { alignItems: 'flex-start' } : {}
}

function RowTextAndValue(props: Readonly<WebListRowProps & { rowValue: ReactNode; rowTrailing: ReactNode }>) {
  const { textMode, wrapValue, trailing, rowValue, rowTrailing } = props
  if (textMode === 'personal') return <span className="flex min-w-0 flex-1 flex-col gap-1"><RowText {...props} />{rowValue}</span>
  if (!wrapValue && textMode !== 'label') return <><RowText {...props} />{rowValue}</>
  const keepsControlInline = (props.toggle || props.readOnly) && textMode === 'label' && trailing && !props.value
  return <span className={`orbit-list-row-label-content flex min-w-0 flex-1 items-center ${keepsControlInline ? '' : 'flex-wrap'}`} style={{ gap: 12, ...labelContentStyle(props) }}><RowText {...props} />{rowValue}{textMode === 'label' ? rowTrailing : null}</span>
}

function rowAccessibleText(props: Pick<WebListRowProps, 'title' | 'description' | 'value'>) {
  return [props.title, props.description, typeof props.value === 'string' ? props.value : undefined].filter(Boolean).join(', ')
}

function ownsPersonalDisclosure(original: Readonly<WebListRowProps>) {
  return (original.textMode === 'personal' || original.valueTextMode === 'personal') && !original.href && !original.onClick && !original.readOnly
}

function useRowDisclosure(original: Readonly<WebListRowProps>) {
  const [disclosed, setDisclosed] = useState(false)
  const contentId = useId()
  const ownsDisclosure = ownsPersonalDisclosure(original)
  const props = ownsDisclosure ? { ...original, accessibilityLabel: original.accessibilityLabel ?? rowAccessibleText(original), expanded: disclosed, personalExpanded: disclosed, controls: contentId, chevron: original.chevron ?? true, onClick: () => setDisclosed(!disclosed) } : original
  const Chevron = ownsDisclosure ? ChevronDown : ChevronRight
  return { props, Chevron, contentId }
}

function switchAccessibility(props: WebListRowProps) {
  return props.toggle ? { role: 'switch', 'aria-checked': props.toggle.checked, 'aria-busy': props.toggle.pending || undefined, 'aria-label': props.accessibilityLabel ?? props.title } : { 'aria-label': props.accessibilityLabel }
}

function rowControl(props: WebListRowProps, children: ReactNode, bodyStyle: ReturnType<typeof getBodyStyle>) {
  const { readOnly, href, onClick, disabled, accessibilityLabel, expanded, controls, toggle } = props
  const fill = props.placement !== undefined ? <span aria-hidden="true" data-press-fill="" data-slot="list-row-body" className="orbit-list-row-outset" style={{ minHeight: bodyStyle.minHeight, paddingBlock: PADDING.rowBlock }} /> : null
  const slot = props.placement !== undefined ? undefined : 'list-row-body'
  const content = <>{fill}{children}</>
  return (readOnly || (!href && !onClick && !toggle) ? (
        <div data-slot={slot} className="flex min-w-0 flex-1 items-center" style={bodyStyle}>{content}</div>
      ) : href && !disabled ? (
        <Link data-slot={slot} href={href} aria-label={accessibilityLabel} aria-expanded={expanded} aria-controls={controls} onClick={onClick} className="orbit-list-row-body flex min-w-0 flex-1 cursor-pointer items-center rounded-[12px] text-left no-underline" style={bodyStyle}>{content}</Link>
      ) : toggle ? (
        <SwitchPrimitive.Root data-slot={slot} checked={toggle.checked} onCheckedChange={(checked) => { if (!toggle.pending) toggle.onChange(checked) }} aria-label={accessibilityLabel ?? props.title} aria-busy={toggle.pending || undefined} disabled={disabled} aria-disabled={!disabled && toggle.pending || undefined} className="orbit-list-row-body flex min-w-0 flex-1 cursor-pointer items-center rounded-[12px] border-0 bg-transparent text-left disabled:cursor-default disabled:opacity-50" style={bodyStyle}>{content}</SwitchPrimitive.Root>
      ) : (
        <button data-slot={slot} type="button" {...switchAccessibility(props)} aria-expanded={expanded} aria-controls={controls} onClick={onClick} disabled={disabled} className="orbit-list-row-body flex min-w-0 flex-1 cursor-pointer items-center rounded-[12px] border-0 bg-transparent text-left disabled:cursor-default disabled:opacity-50" style={bodyStyle}>{content}</button>
      ))
}

export function ListRow(original: Readonly<WebListRowProps>) {
  const { props: disclosedProps, Chevron, contentId } = useRowDisclosure(original)
  const props = disclosedProps.toggle ? { ...disclosedProps, textMode: 'label' as const } : disclosedProps
  const { accessibilityLabel, action, chevron = true, href, onClick, readOnly = false } = props
  const body: ReactNode = <RowBody {...props} />
  const content = <span data-slot="list-row-content" id={contentId} className="flex min-w-0 flex-1 items-center" style={getContentStyle(props.textMode, !!props.wrapTitle && !!props.trailing, alignsFirstLine(props))}>{body}{!readOnly && !props.toggle && chevron ? <RowChevron Chevron={Chevron} disabled={props.disabled} textMode={props.textMode} /> : null}</span>
  const bodyStyle = getBodyStyle(hasSupportingLine(props), props.placement !== undefined, props.placement === 'field')

  const actionBody = rowControl(props, content, bodyStyle)

  return (
    <div data-text-mode={props.textMode} className={`orbit-list-row-shell ${action ? 'orbit-list-action-surface' : ''} flex items-stretch ${props.placement !== undefined ? 'orbit-list-row-column' : ''} ${props.placement === 'field' ? 'orbit-list-row-field' : ''}`} style={{ minHeight: 52, marginBlock: action ? SPACING.s4 : undefined }}>
      {(props.textMode === 'personal' || props.valueTextMode === 'personal') && props.personalExpanded !== undefined && !readOnly && (href || onClick) ? <PersonalTextAction className="flex-1" label={accessibilityLabel ?? rowAccessibleText(props)} contentClassName="flex min-w-0 flex-1 items-center" contentStyle={{ ...bodyStyle, opacity: props.disabled ? 0.5 : undefined }} control={actionBody} /> : actionBody}
      {action ? (
        <button type="button" aria-label={action.label} onClick={action.onPress} className="press-hit-layer orbit-list-row-action flex size-[var(--touch-min)] shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent motion-safe:active:scale-[0.96]" style={getActionStyle(!!props.description)}>
          <span className="flex shrink-0 items-center justify-center" style={{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN }}>
            <Icon name={action.icon} size={20} color={action.danger ? 'var(--status-bad)' : 'var(--fg-2)'} />
          </span>
        </button>
      ) : null}
    </div>
  )
}
