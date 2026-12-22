'use client'

import { Proposed } from '@/components/ui/proposed'
import { TypedTextarea } from '@/components/ui/typed-textarea'
import type { InputProps } from '@orbit/shared/contracts/forms'
import { useEffect, useId, useRef, type ChangeEvent } from 'react'

const CONTROL_STYLE = { width: '100%', minWidth: 0, appearance: 'none', border: 0, background: 'transparent', outline: 'none', fontFamily: 'var(--font-sans)', fontSize: 16, lineHeight: '24px', color: 'var(--fg-1)', padding: "var(--orbit-space-12) var(--orbit-space-16)" } as const

function fieldMinHeight(props: InputProps) {
  return props.minimumHeight ?? (props.radius === 16 ? 56 : 54)
}

function fieldPaddingBlock(props: InputProps) {
  return props.minimumHeight === undefined ? undefined : (props.minimumHeight - Number.parseInt(CONTROL_STYLE.lineHeight, 10)) / 2
}

function getDescriptionId(error: string | undefined, hint: string | undefined, errorId: string, hintId: string) {
  if (error && hint) return `${errorId} ${hintId}`
  if (error) return errorId
  return hint ? hintId : undefined
}

function Marks({ value, marks, label }: Readonly<{ value: string; marks: readonly { start: number; end: number }[] | undefined; label: string | undefined }>) {
  if (!marks?.length) return null
  return <div aria-label={label} role="list" className="flex flex-wrap gap-1 border-t border-[var(--hairline)] px-4 py-2 text-xs text-[var(--fg-3)]">{marks.map((mark) => <mark role="listitem" key={`${mark.start}-${mark.end}`} className="rounded-[8px] bg-[var(--bg-well)] px-2 py-1 text-[var(--fg-2)]">{value.slice(mark.start, mark.end)}</mark>)}</div>
}

function Captions({ error, errorId, hint, hintId }: Readonly<{ error?: string; errorId: string; hint?: string; hintId: string }>) {
  return <>{error ? <span id={errorId} role="alert" className="text-xs text-[var(--status-bad-text)]">{error}</span> : null}{hint ? <span id={hintId} className="text-xs text-[var(--fg-2)]">{hint}</span> : null}</>
}

function multilineControlStyle(rows: number | undefined, proposed: boolean | undefined, mono: boolean | undefined) {
  return { ...CONTROL_STYLE, minHeight: 54, color: proposed ? 'var(--fg-3)' : CONTROL_STYLE.color, fieldSizing: rows === 1 ? 'content' as const : undefined, fontFamily: mono ? 'var(--font-mono)' : 'var(--font-sans)' }
}

function Control({ props, controlId, descriptionId }: Readonly<{ props: InputProps; controlId: string; descriptionId: string | undefined }>) {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const multiline = props.multiline === true
  const isProposed = Boolean(props.proposed)
  const marks = multiline && 'marks' in props ? props.marks : undefined
  const marksLabel = multiline && 'marksLabel' in props ? props.marksLabel : undefined
  useEffect(() => { if (props.focusRequest) inputRef.current?.focus() }, [props.focusRequest])
  const shared = {
    id: controlId,
    name: props.name,
    value: props.value,
    placeholder: props.placeholder,
    disabled: props.disabled,
    required: props.required,
    maxLength: props.maxLength,
    inputMode: props.inputMode,
    autoComplete: props.autoComplete,
    spellCheck: props.kind === 'email' ? false : undefined,
    autoFocus: props.autoFocus,
    'aria-invalid': props.error ? true : undefined,
    'aria-describedby': descriptionId,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => props.onChange(event.target.value),
    onBlur: props.onBlur,
    className: 'block resize-none placeholder:text-[var(--fg-3)]',
  } as const
  if (multiline) return <><TypedTextarea proposed={isProposed} {...shared} ref={(control) => { inputRef.current = control }} onKeyDown={(event) => { if (!event.nativeEvent.isComposing && event.key === 'Enter' && !event.shiftKey && props.onSubmit) { event.preventDefault(); props.onSubmit() } }} rows={props.rows} style={multilineControlStyle(props.rows, isProposed, props.mono)} /><Marks value={props.value} marks={marks} label={marksLabel} /></>
  return <div className="flex items-center"><input {...shared} ref={(control) => { inputRef.current = control }} type={props.kind ?? 'text'} onKeyDown={(event) => { if (event.key === 'Escape' && props.onCancel) { event.preventDefault(); event.stopPropagation(); props.onCancel() } if (!event.nativeEvent.isComposing && event.key === 'Enter' && props.onSubmit) { event.preventDefault(); props.onSubmit() } }} style={{ ...CONTROL_STYLE, paddingBlock: fieldPaddingBlock(props), color: isProposed ? 'var(--fg-3)' : CONTROL_STYLE.color, minHeight: fieldMinHeight(props), fontFamily: props.mono ? 'var(--font-mono)' : 'var(--font-sans)' }} />{props.trailing ? <span className="shrink-0 pr-4">{props.trailing}</span> : null}</div>
}

export function Input(props: Readonly<InputProps>) {
  const controlId = useId()
  const errorId = useId()
  const hintId = useId()
  const descriptionId = getDescriptionId(props.error, props.hint, errorId, hintId)
  const isProposed = Boolean(props.proposed)
  const restingRing = props.error
    ? 'after:shadow-[inset_0_0_0_2px_var(--status-bad)]'
    : isProposed
      ? ''
      : 'after:shadow-[inset_0_0_0_1px_var(--border-control)]'
  // WHY: Autofill paints above the wrapper's background, so the perimeter must paint above the control https://github.com/thomasluizon/orbit-tickets/issues/969
  const controlClass = `orbit-field-hover-overlay relative overflow-hidden ${props.radius === 16 ? 'rounded-[16px]' : 'rounded-[12px]'} bg-[var(--bg-field)] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] has-[input:focus-visible]:after:shadow-[inset_0_0_0_2px_var(--primary)] has-[textarea:focus-visible]:after:shadow-[inset_0_0_0_2px_var(--primary)] forced-colors:border-2 forced-colors:border-[CanvasText] forced-colors:has-[input:focus-visible]:border-[Highlight] forced-colors:has-[textarea:focus-visible]:border-[Highlight] ${restingRing} ${props.disabled ? 'opacity-60' : ''}`
  return <div className="flex w-full flex-col gap-2" data-input-root="" data-multiline={props.multiline ? '' : undefined} data-error={props.error ? '' : undefined}><label htmlFor={controlId} className={props.hideLabel ? 'sr-only' : 'flex items-center gap-2 text-sm font-medium text-[var(--fg-2)]'}>{props.labelIcon}{props.label}</label><Proposed keepMounted inset appearance={props.error ? 'plain' : undefined} proposed={isProposed} scope="field" label={props.proposed?.label ?? ''}><div data-focus-perimeter="" className={controlClass} style={{ minHeight: fieldMinHeight(props) }}><Control props={props} controlId={controlId} descriptionId={descriptionId} /></div></Proposed><Captions error={props.error} errorId={errorId} hint={props.hint} hintId={hintId} /></div>
}
