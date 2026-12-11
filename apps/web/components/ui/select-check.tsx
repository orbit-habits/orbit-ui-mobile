'use client'

import { SPACING } from '@orbit/shared/theme'
import { useId, useState, type ReactNode, type CSSProperties } from 'react'
import { ChevronDown } from '@/components/ui/icons'
import { usePersonalTextContentRef } from '@/components/ui/personal-text-action'
import { PersonalText } from '@/components/ui/personal-text'
import type { RadioRowProps } from '@orbit/shared/contracts/lists'
import { RadioItem } from '@/components/ui/radio-group'

const ROW_INDENTS = [SPACING.s16, SPACING.s24, SPACING.s32, SPACING.s48, SPACING.s64, SPACING.s96] as const

/** Kit Radio glyph (visual only) — for rows that manage their own press target. */
export function RadioGlyph({ selected, size, proposed = false }: Readonly<{ selected: boolean; size: number; proposed?: boolean }>) {
  return (
    <span
      data-slot="list-row-trailing"
      aria-hidden="true"
      className="inline-flex items-center justify-center rounded-full shrink-0"
      style={{
        width: size,
        height: size,
        background: selected ? proposed ? 'var(--fg-3)' : 'var(--primary)' : 'transparent',
        boxShadow: selected ? 'none' : 'inset 0 0 0 2px var(--radio-row-track,var(--track-empty))',
      }}
    >
      {selected && (
        <span
          className="rounded-full"
          style={{
            width: Math.round(size * 0.375),
            height: Math.round(size * 0.375),
            background: 'var(--fg-on-primary)',
          }}
        />
      )}
    </span>
  )
}

function RadioRowContent({ label, selection, hideMeta, wrapLabel, textMode, description, selected = false, leading, meta, tag, disabled, reason, secondaryColor, contentId, disclosed, proposed }: Readonly<Pick<RadioRowProps, 'label' | 'selection' | 'hideMeta' | 'wrapLabel' | 'textMode' | 'description' | 'selected' | 'leading' | 'meta' | 'tag' | 'disabled' | 'reason' | 'proposed'> & { secondaryColor: string; contentId: string; disclosed: boolean }>) {
  const personalColor = proposed ? 'var(--radio-row-secondary,var(--fg-3))' : 'var(--fg-1)'
  const selectionColor = selection && !selected ? 'var(--fg-2)' : 'var(--fg-1)'
  const optionColor = proposed ? 'var(--radio-row-secondary,var(--fg-3))' : selectionColor
  const supportingReason = Boolean(disabled && textMode === 'personal' && reason)
  const title = <>
      {leading ? <span data-slot="list-row-icon" className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[var(--r-well)]">{leading}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col justify-center" style={radioTextBlockStyle(wrapLabel)}>
        {textMode === 'personal' ? <span className="block min-w-0" style={{ color: personalColor }}><PersonalText data-slot="list-row-title" id={contentId} expanded={disabled ? disclosed : selected} onKeyDown={(event) => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) event.stopPropagation() }} size="base" weight={400} leading="readable" tone="inherit">{label}</PersonalText></span> : <span data-slot="list-row-title" style={{ color: optionColor, fontFamily: 'var(--font-sans)', ...radioLabelStyle(wrapLabel) }}>{label}</span>}
        {description ? <span className="orbit-radio-row-secondary" style={{ color: secondaryColor, fontFamily: 'var(--font-sans)', fontSize: 14, lineHeight: 1.4 }}>{description}</span> : null}
        {!supportingReason && disabled && reason ? <span style={{ color: secondaryColor, fontFamily: 'var(--font-sans)', fontSize: 12, lineHeight: 1.4 }}>{reason}</span> : null}
      </span>
    </>
  const metadata = <RadioRowMetadata meta={meta} hideMeta={hideMeta} tag={tag} secondaryColor={secondaryColor} supportingReason={supportingReason} />
  const glyph = wrapLabel ? <span className="flex shrink-0 items-center" style={{ minHeight: 'calc(var(--fs-base) * 1.4)' }}>
      <RadioGlyph selected={selected} size={24} proposed={proposed} />
    </span> : <RadioGlyph selected={selected} size={24} proposed={proposed} />
  return supportingReason ? <span className="flex min-w-0 flex-1 flex-col" style={{ gap: SPACING.s8 }}>
    <span className="flex min-h-12 min-w-0 items-start" style={{ gap: SPACING.s12 }}>{title}{glyph}</span>
    {metadata}
    <span style={{ color: secondaryColor, fontFamily: 'var(--font-sans)', fontSize: 12, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{reason}</span>
  </span> : <>{title}{metadata}{glyph}</>
}

function RadioRowMetadata({ meta, hideMeta, tag, secondaryColor, supportingReason }: Readonly<Pick<RadioRowProps, 'meta' | 'hideMeta' | 'tag'> & { secondaryColor: string; supportingReason: boolean }>) {
  if ((!meta || hideMeta) && !tag) return null
  const metadata = <>
    {meta && !hideMeta ? <span className="orbit-radio-row-secondary shrink-0" style={{ color: secondaryColor, fontFamily: 'var(--font-mono)', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{meta}</span> : null}
    {tag ? <span className="orbit-radio-row-secondary shrink-0 uppercase" style={{ color: secondaryColor, fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600, letterSpacing: '0.08em' }}>{tag}</span> : null}
  </>
  return supportingReason ? <span className="flex min-w-0 flex-wrap items-center" style={{ gap: SPACING.s12 }}>{metadata}</span> : metadata
}

function radioTextBlockStyle(wrapLabel: boolean | undefined): CSSProperties {
  return { gap: SPACING.s4, minHeight: wrapLabel ? 24 : undefined }
}

function radioRowStyle(depth: number, selected: boolean, disabled: boolean, proposed: boolean, wrapLabel: boolean | undefined, leading: ReactNode): CSSProperties {
  return {
    gap: 12,
    display: wrapLabel ? 'grid' : undefined,
    gridTemplateColumns: wrapLabel ? `${leading ? 'auto ' : ''}minmax(0, 1fr)` : undefined,
    gridAutoFlow: wrapLabel ? 'column' : undefined,
    gridAutoColumns: wrapLabel ? 'auto' : undefined,
    alignContent: 'center',
    alignItems: wrapLabel ? 'start' : 'center',
    minHeight: 52,
    paddingBlock: SPACING.s8,
    paddingInlineStart: ROW_INDENTS[Math.min(5, Math.max(0, Math.trunc(depth)))],
    paddingInlineEnd: SPACING.s16,
    background: disabled && selected ? proposed ? 'var(--bg-well)' : 'rgba(var(--primary-rgb), 0.10)' : undefined,
    ...(proposed ? { '--selection-ring-color': 'var(--fg-3)' } : {}),
    borderRadius: 'var(--r-well)',
    opacity: disabled ? 0.5 : 1,
  } as const
}

function radioRowFill(selected: boolean, proposed: boolean): string {
  if (!selected) return 'bg-transparent'
  return proposed ? 'bg-[var(--bg-well)]' : 'bg-[rgba(var(--primary-rgb),0.10)]'
}

export function RadioRow({ label, selection, hideMeta, wrapLabel, textMode, description, selected = false, onSelect, onFocus, onBlur, leading, depth = 0, meta, tag, disabled = false, busy = false, reason, proposed = false }: Readonly<RadioRowProps>) {
  const contentId = useId()
  const [disclosed, setDisclosed] = useState(false)
  const secondaryColor = selected ? 'var(--fg-2)' : 'var(--radio-row-secondary,var(--fg-3))'
  const content = <RadioRowContent label={label} selection={selection} hideMeta={hideMeta} wrapLabel={wrapLabel} textMode={textMode} description={description} selected={selected} leading={leading} meta={meta} tag={tag} disabled={disabled || busy} reason={reason} secondaryColor={secondaryColor} contentId={contentId} disclosed={disclosed} proposed={proposed} />
  const style = radioRowStyle(depth, selected, disabled || busy, proposed, wrapLabel, leading)
  const accessibilityLabel = textMode === 'personal' || hideMeta
    ? [label, description, meta, tag, disabled || busy ? reason : null].filter(Boolean).join(', ')
    : undefined
  const contentRef = usePersonalTextContentRef(accessibilityLabel ?? label)

  const control = <RadioItem selected={selected} onSelect={onSelect} disabled={disabled} busy={busy}><button
    type="button"
    role="radio"
    data-slot="list-row-body"
    aria-label={accessibilityLabel}
    aria-checked={selected}
    aria-disabled={busy || undefined}
    onFocus={onFocus}
    onBlur={onBlur}
    className={`orbit-selection-ring orbit-selection-ring-thin orbit-radio-row flex w-full cursor-pointer items-center border-0 text-left transition-[background-color,scale] duration-[var(--dur-hover),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)] ${busy ? '' : 'press-hit-layer motion-safe:enabled:active:scale-[0.96] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)]'} focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--fg-1)] ${radioRowFill(selected, proposed)} ${textMode === 'personal' ? 'peer absolute inset-0' : ''}`}
    style={style}
  >{textMode === 'personal' ? null : content}</button></RadioItem>

  if (!disabled && textMode === 'personal') return <div className="relative min-w-0 has-[>button:enabled]:hover:[--radio-row-secondary:var(--fg-2)] has-[>button:enabled]:hover:[--radio-row-track:var(--fg-3)] has-[>button:enabled:active]:[--radio-row-secondary:var(--fg-2)] has-[>button:enabled:active]:[--radio-row-track:var(--fg-3)]">
    {control}
    <div ref={contentRef} className={`pointer-events-none relative flex w-full min-w-0 items-center transition-[scale] duration-[var(--dur-press)] ease-[var(--ease-out)] ${busy ? '' : 'motion-safe:peer-enabled:peer-active:scale-[0.96]'}`} style={{ ...style, background: undefined, boxShadow: undefined }}>{content}</div>
  </div>

  return disabled ? <DisabledRadioRow label={label} textMode={textMode} accessibilityLabel={accessibilityLabel} contentId={contentId} selected={selected} disclosed={disclosed} supportingReason={Boolean(reason)} onToggle={() => setDisclosed(!disclosed)} style={style}>{content}</DisabledRadioRow> : control
}

function DisabledRadioRow({ label, textMode, accessibilityLabel, contentId, selected, disclosed, supportingReason, onToggle, style, children }: Readonly<{
  label: string
  textMode: RadioRowProps['textMode']
  accessibilityLabel?: string
  contentId: string
  selected: boolean
  disclosed: boolean
  supportingReason: boolean
  onToggle: () => void
  style: ReturnType<typeof radioRowStyle>
  children: ReactNode
}>) {
  const contentRef = usePersonalTextContentRef(accessibilityLabel ?? label)
  if (textMode !== 'personal') return <div data-slot="list-row-body" role="radio" aria-label={accessibilityLabel} aria-checked={selected} aria-disabled="true" className="orbit-selection-ring orbit-selection-ring-thin flex min-w-0 items-center" style={style}>{children}</div>
  return <div className="flex min-w-0 items-center">
    <div className="relative min-w-0 flex-1">
      <div data-slot="list-row-body" role="radio" aria-label={accessibilityLabel} aria-checked={selected} aria-disabled="true" className="orbit-selection-ring orbit-selection-ring-thin absolute inset-0" style={{ ...style, padding: SPACING.s0 }} />
      <div ref={contentRef} className="flex min-w-0 items-center" style={{ ...style, background: undefined, boxShadow: undefined }}>{children}</div>
    </div>
    <button type="button" aria-label={label} aria-expanded={disclosed} aria-controls={contentId} onClick={onToggle} style={{ alignSelf: supportingReason ? 'flex-start' : undefined }} className="orbit-hover-text flex min-h-12 min-w-12 items-center justify-center rounded-[12px] p-2 enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] focus-visible:outline focus-visible:outline-2 transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)]"><ChevronDown aria-hidden="true" size={20} strokeWidth={2} className={disclosed ? 'rotate-180' : undefined} /></button>
  </div>
}

function radioLabelStyle(wrapLabel: boolean | undefined) {
  return {
    fontSize: wrapLabel ? 'var(--fs-base)' : 16,
    lineHeight: wrapLabel ? 1.4 : 1.3,
  }
}
