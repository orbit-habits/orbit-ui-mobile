'use client'

import { SPACING, motionSprings, resolveMotionPreset } from '@orbit/shared/theme'
import { useEffect, useRef, useState } from 'react'
import { animate } from 'motion/react'
import { useFlag } from '@/hooks/use-flag'
import { useViewportMatch } from '@/hooks/use-viewport-match'


import { PersonalTextAction } from '@/components/ui/personal-text-action'
import { PersonalText } from '@/components/ui/personal-text'

import type { CheckRowProps } from '@orbit/shared/contracts/forms'
import { Checkbox } from './checkbox'
import { Check, CheckCircle, Circle } from './icons'
import { SkeletonFace } from './skeleton'
import { Text, type TextTone } from './text'

export function CheckRow({
  leading,
  label,
  placement = 'inset',
  textMode,
  variant,
  onOpenLabel,
  labelExpanded,
  labelControls,
  checked,
  selection = false,
  proposed = false,
  wrapLabel = false,
  onChange,
  description,
  error,
  value,
  disabled = false,
  loading = false,
}: Readonly<CheckRowProps>) {
  const wrapStyles = checkRowWrapStyles(wrapLabel)
  if (textMode === 'personal' && onOpenLabel) return <PersonalCheckRow leading={leading} selection={selection} placement={placement} label={label} variant={variant} onOpenLabel={onOpenLabel} labelExpanded={labelExpanded} labelControls={labelControls} checked={checked} onChange={onChange} description={description} error={error} value={value} disabled={disabled} loading={loading} />
  if (placement === 'column') return <ColumnCheckRow label={label} checked={checked} onChange={onChange} description={description} error={error} value={value} disabled={disabled} loading={loading} />
  return (
    <button
      data-slot="list-row-body"
      style={{ ...wrapStyles.row, minHeight: error || description ? 68 : 52, paddingInline: SPACING.s16, paddingBlock: SPACING.s12, gap: 12 }}
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      aria-busy={loading || undefined}
      {...waitingControlProps(disabled, loading, () => onChange(!checked))}
      data-checked={checked ? '' : undefined}
      data-loading={loading ? '' : undefined}
      data-error={error ? '' : undefined}
      className={`group/check-row orbit-hover-text orbit-press-content flex w-full items-center rounded-[12px] border-0 bg-transparent text-left transition-[background-color] duration-[var(--dur-hover)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] ${dimWhenDisabled(loading)}`}
    >
      <span aria-hidden="true" className="flex shrink-0 items-center" style={wrapStyles.control}>
        <Checkbox checked={checked} onChange={onChange} error={Boolean(error)} loading={loading} as="span" />
      </span>
      <CheckRowCopy label={label} personal={textMode === 'personal'} selection={selection} proposed={proposed} checked={checked} wrapLabel={wrapLabel} error={error} description={description} />
      {value !== undefined ? <span className="shrink-0"><Text role="meta" tone="fg2" fit="label">{value}</Text></span> : null}
    </button>
  )
}

function CheckRowLabelText({ label, personal, selection, proposed, checked, wrapLabel }: Readonly<Pick<CheckRowProps, 'label' | 'selection' | 'proposed' | 'checked' | 'wrapLabel'> & { personal: boolean }>) {
  if (personal) return <span data-slot="check-row-label" className={`text-base font-medium ${checkRowLabelClass(Boolean(selection), Boolean(proposed), checked)}`} style={checkRowWrapStyles(Boolean(wrapLabel)).label}><PersonalText>{label}</PersonalText></span>
  const lifted = !selection && (proposed || checked)
  return <span data-slot="check-row-label" className={`min-w-0${lifted ? ' group-hover/check-row:[--fg-3:var(--fg-2)] group-active/check-row:[--fg-3:var(--fg-2)]' : ''}`}>
    <Text role="body" tone={checkRowLabelTone(Boolean(selection), Boolean(proposed), checked)} fit={wrapLabel ? 'prose' : 'label'}>{label}</Text>
  </span>
}

function CheckRowCopy({ error, description, proposed, ...label }: Readonly<Pick<CheckRowProps, 'label' | 'selection' | 'proposed' | 'checked' | 'wrapLabel' | 'error' | 'description'> & { personal: boolean }>) {
  const lifted = proposed && !error ? 'group-hover/check-row:[--fg-3:var(--fg-2)] group-active/check-row:[--fg-3:var(--fg-2)]' : undefined
  return <span className="flex min-w-0 flex-1 flex-col" style={{ gap: 4 }}>
    <CheckRowLabelText {...label} proposed={proposed} />
    {error || description ? <span data-slot="check-row-description" className={lifted}><Text role="secondary" tone={error ? 'statusBadText' : proposed ? 'fg3' : 'fg2'} fit="prose">{error ?? description}</Text></span> : null}
  </span>
}

function ColumnCheckRow({ label, checked, onChange, description, error, value, disabled, loading }: Readonly<CheckRowProps>) {
  return <div className="orbit-list-row-column">
    <button type="button" role="checkbox" aria-label={label} aria-checked={checked} aria-busy={loading || undefined} {...waitingControlProps(disabled, loading, () => onChange(!checked))} data-loading={loading ? '' : undefined} data-error={error ? '' : undefined} className={`orbit-list-row-body orbit-hover-text relative flex w-full items-center rounded-[12px] border-0 bg-transparent text-left ${dimWhenDisabled(loading)}`} style={{ minHeight: error || description ? 68 : 52, paddingInline: SPACING.s0, paddingBlock: SPACING.s12, gap: 8 }}>
      <span aria-hidden="true" data-slot="list-row-body" data-press-fill="" className="orbit-list-row-outset" />
      <span data-slot="list-row-content" className="flex min-w-0 flex-1 flex-col" style={{ gap: 4 }}>
        <Text role="row" tone="fg1" fit="label">{label}</Text>
        {error || description ? <span data-slot="check-row-description"><Text role="secondary" tone={error ? 'statusBadText' : 'fg2'} fit="prose">{error ?? description}</Text></span> : null}
      </span>
      {value !== undefined ? <span className="relative shrink-0"><Text role="meta" tone="fg2" fit="label">{value}</Text></span> : null}
      <span aria-hidden="true" style={{ minHeight: 'max(28px, 1.38125rem)', alignSelf: 'flex-start' }} className="relative flex w-4 shrink-0 items-center justify-center text-[var(--fg-1)]">
        <span data-slot="check-row-indicator" className="relative isolate grid size-4 place-items-center rounded-[var(--r-well)]">
          {loading ? <SkeletonFace /> : null}
          {checked ? <Check size={16} strokeWidth={1.5} /> : null}
        </span>
      </span>
    </button>
  </div>
}

function personalLabelContentStyle(calendarDay: boolean) {
  return { gap: 4, minHeight: calendarDay ? 68 : 56, paddingBlock: SPACING.s12 }
}

function personalControlStyle(selection: boolean) {
  return selection ? { minHeight: `calc(var(--fs-base) * 1.4 + ${SPACING.s12 * 2}px)` } : undefined
}

function personalRowStyle(calendarDay: boolean, supportingText: boolean, placement: CheckRowProps['placement'], selection: boolean) {
  return { minHeight: calendarDay || supportingText ? 68 : 52, paddingInlineStart: SPACING.s16,
    paddingInlineEnd: calendarDay ? SPACING.s16 : SPACING.s4, marginInline: placement === 'column' ? -SPACING.s16 : undefined,
    paddingBlock: SPACING.s0, gap: calendarDay ? SPACING.s16 : SPACING.s0, alignItems: selection ? 'flex-start' as const : undefined }
}

function personalContentClassName(leading: CheckRowProps['leading']) {
  return leading ? 'flex items-center gap-2' : 'flex flex-col justify-center'
}

function useCheckSettle(checked: boolean): number | null {
  const guided = useFlag('orbit_guided_flows')
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const [shown, setShown] = useState(checked)
  const [logged, setLogged] = useState(false)
  if (checked !== shown) {
    setShown(checked)
    setLogged(checked)
  }
  return logged && guided && !reducedMotion ? resolveMotionPreset('success-feedback').scaleFrom : null
}

function CalendarDayCheck({ checked, loading }: Readonly<{ checked: boolean; loading: boolean }>) {
  const settleFrom = useCheckSettle(checked)
  const checkRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const check = checkRef.current
    if (settleFrom === null || !check) return undefined
    const settle = animate(settleFrom, 1, {
      type: 'spring', ...motionSprings.completion,
      onUpdate: (scale) => { check.style.transform = `scale(${scale})` },
      onComplete: () => check.style.removeProperty('transform'),
    })
    return () => {
      settle.stop()
      check.style.removeProperty('transform')
    }
  }, [settleFrom])
  const CircleIcon = checked ? CheckCircle : Circle
  return <span ref={checkRef} data-check-settle={settleFrom === null ? undefined : ''} className="relative isolate grid size-6 place-items-center rounded-full">
    {loading ? <SkeletonFace /> : null}
    <CircleIcon data-slot="calendar-day-circle" size={24} stroke={1.5} aria-hidden="true" focusable="false" className="text-[var(--fg-1)]" />
  </span>
}

function PersonalCheckRow({ leading, label, selection = false, placement, variant, onOpenLabel, labelExpanded, labelControls, checked, onChange, description, error, value, disabled, loading }: Readonly<CheckRowProps>) {
  const calendarDay = variant === 'calendar-day'
  return (
    <div data-slot="list-row-body" className="flex min-w-0 items-center" style={personalRowStyle(calendarDay, Boolean(error || description || value !== undefined), placement, selection)}>
      <PersonalTextAction label={label} className="flex-1" contentClassName={personalContentClassName(leading)} contentStyle={personalLabelContentStyle(calendarDay)} controlDecoration={<span aria-hidden="true" data-press-fill="" className="orbit-check-row-fill" />} control={<button type="button" disabled={disabled} data-variant={variant} onClick={onOpenLabel} aria-label={label} aria-expanded={labelExpanded} aria-controls={labelControls} style={{ gap: 4 }} className="orbit-check-row-label orbit-hover-text flex min-w-0 flex-1 flex-col justify-center rounded-[12px] border-0 bg-transparent text-start transition-[background-color] duration-[var(--dur-hover)] ease-[var(--ease-standard)]">
        {leading}
        <span className="flex min-w-0 flex-1 flex-col" style={{ gap: 4 }}>
        <PersonalText id={labelControls} expanded={(selection || placement === 'column') && labelExpanded} style={{ paddingInline: placement === 'column' ? SPACING.s0 : undefined, lineHeight: selection ? 1.4 : undefined }} className={`text-base ${calendarDay ? 'font-normal' : 'font-medium'} ${checkRowLabelClass(selection, false, checked, true)}`}>{label}</PersonalText>
        {error || description ? <span data-slot="check-row-description"><Text role="secondary" tone={error ? 'statusBadText' : 'fg2'} fit="prose">{error ?? description}</Text></span> : null}
        {value !== undefined ? <Text role="meta" tone="fg2" fit="label">{value}</Text> : null}
        </span>
      </button>} />
      <button type="button" role="checkbox" style={personalControlStyle(selection)} data-variant={variant} aria-label={label} aria-checked={checked} aria-busy={loading || undefined} {...waitingControlProps(disabled, loading, () => onChange(!checked))} data-loading={loading ? '' : undefined} className={`orbit-check-row-control orbit-press-content relative grid ${calendarDay ? 'size-6' : 'size-[56px]'} shrink-0 place-items-center rounded-[12px] border-0 bg-transparent transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] ${dimWhenDisabled(loading)}`}>
        <span aria-hidden="true" data-press-fill="" className="orbit-check-row-fill grid place-items-center p-2">
          {calendarDay ? <CalendarDayCheck checked={checked} loading={Boolean(loading)} /> : <Checkbox checked={checked} onChange={onChange} error={Boolean(error)} loading={loading} as="span" />}
        </span>
      </button>
    </div>
  )
}

function waitingControlProps(disabled: boolean | undefined, loading: boolean | undefined, activate: () => void) {
  return { disabled, 'aria-disabled': loading && !disabled ? true : undefined, onClick: loading ? undefined : activate }
}

function dimWhenDisabled(loading: boolean | undefined): string {
  return loading ? '' : 'disabled:opacity-60'
}

function checkRowWrapStyles(wrapLabel: boolean) {
  return {
    row: { alignItems: wrapLabel ? 'flex-start' as const : undefined },
    control: { minHeight: wrapLabel ? 'calc(var(--fs-base) * 1.55)' : undefined },
    label: { lineHeight: wrapLabel ? 1.4 : undefined },
  }
}

function checkRowLabelTone(selection: boolean, proposed: boolean, checked: boolean): TextTone {
  if (selection) return checked ? 'fg1' : 'fg2'
  return proposed || checked ? 'fg3' : 'fg1'
}

function checkRowLabelClass(selection: boolean, proposed: boolean, checked: boolean, personal = false) {
  if (personal && !selection) return 'text-[var(--fg-1)]'
  if (selection) return checked ? 'text-[var(--fg-1)]' : 'text-[var(--fg-2)]'
  return proposed || checked ? 'text-[var(--fg-3)] group-hover/check-row:text-[var(--fg-2)] group-active/check-row:text-[var(--fg-2)]' : 'text-[var(--fg-1)]'
}
