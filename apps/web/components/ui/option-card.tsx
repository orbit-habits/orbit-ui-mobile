'use client'

import { createContext, useCallback, useContext, useEffect, useId, useState } from 'react'
import type { OptionCardProps } from '@orbit/shared/contracts/flow'
import { createOptionReasons, type ReportOptionReason } from '@orbit/shared/hooks'
import { SkeletonFace } from '@/components/ui/skeleton'
import { Text } from '@/components/ui/text'

const ARROW_KEYS = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']

const OptionReasonContext = createContext<ReportOptionReason | null>(null)
const { useReportedReason, useOptionReasons } = createOptionReasons({ useCallback, useEffect, useId, useState })

/** The grid of the quick options of one question. A disabled option reports its reason here, and the group shows each different reason once, centred, 8 under the grid. */
export function OptionGroup({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  const { report, shown } = useOptionReasons()
  return (
    <div data-option-block="" className="flex w-full flex-col gap-2">
      <OptionReasonContext value={report}>
        <fieldset aria-label={label} data-option-group="" className="m-0 grid w-full min-w-0 grid-cols-1 lg:grid-cols-2 gap-3 short:gap-2 border-0 p-0">{children}</fieldset>
      </OptionReasonContext>
      {shown.map((reason) => <p key={reason} data-option-reason="" className="text-center text-xs text-[var(--fg-3)]">{reason}</p>)}
    </div>
  )
}

/** Arrow keys move focus between the options of one question. They never select: only Enter, Space or a press does. */
export function moveFocusBetweenOptions(event: React.KeyboardEvent<HTMLButtonElement>) {
  if (!ARROW_KEYS.includes(event.key)) return
  const group = event.currentTarget.closest('[data-option-group]')
  const options = [...(group?.querySelectorAll<HTMLButtonElement>('[data-option-card]:not(:disabled)') ?? [])]
  const current = options.indexOf(event.currentTarget)
  if (current < 0) return
  event.preventDefault()
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
  options[(current + step + options.length) % options.length]?.focus()
}

function optionCardLabel(label: string, wide: boolean, personal: boolean, proposed: boolean): React.ReactNode {
  const tone = proposed ? 'fg3' : 'fg1'
  if (personal) return <Text role="row" fit="user" lines={wide ? 1 : 2} align="center" tone={tone}>{label}</Text>
  return <Text role="row" fit="label" align="center" tone={tone}>{label}</Text>
}

/** A quick option. A press answers. Selection takes the `--primary` ring and focus takes the `--fg-1` ring. A proposed option is Orbit's guess: it keeps its size and draws the dashed outline inside its own card, with the label in `--fg-3`. An app label renders through `Text fit="label"`: it holds one line at its natural width and never ends in an ellipsis. A personal option renders its label through `Text fit="user"` and ends in a tail ellipsis after two lines, or after one line when `wide` is set; its accessible name keeps the full label. An option that waits for its own request keeps its label over the skeleton face. */
export function OptionCard({ label, selected = false, disabled = false, disabledReason, loading = false, wide = false, personal = false, proposed, leading, onSelect, onHighlight }: Readonly<OptionCardProps>) {
  const reason = disabled && disabledReason ? disabledReason : null
  const inGroup = useReportedReason(useContext(OptionReasonContext), reason)
  const content = (
    <>
      <button
        type="button"
        data-option-card=""
        data-selected={selected || undefined}
        data-proposed={proposed ? '' : undefined}
        aria-pressed={selected}
        aria-busy={loading || undefined}
        disabled={disabled || loading}
        onClick={onSelect}
        onKeyDown={moveFocusBetweenOptions}
        onFocus={() => onHighlight?.(true)}
        onBlur={() => onHighlight?.(false)}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHighlight?.(true) }}
        onPointerLeave={(event) => { if (event.pointerType === 'mouse') onHighlight?.(false) }}
        // eslint-disable-next-line local/spacing-scale -- The icon to label gap of a quick option is 10 by the guided flow design.
        className={`orbit-option-card press-hit-layer isolate${leading ? ' gap-2.5' : ''}`}
      >
        {loading ? <SkeletonFace /> : null}
        {leading ? <span aria-hidden="true" className="inline-flex shrink-0">{leading}</span> : null}
        {optionCardLabel(label, wide, personal, Boolean(proposed))}
      </button>
      {reason && !inGroup ? <span className="text-center text-xs text-[var(--fg-3)]">{reason}</span> : null}
    </>
  )
  if (proposed) {
    return (
      <fieldset aria-label={proposed.label} data-option-wide={wide || undefined} className={`m-0 flex min-w-0 flex-col gap-1 border-0 p-0${wide ? ' col-span-full' : ''}`}>
        {content}
      </fieldset>
    )
  }
  return (
    <div data-option-wide={wide || undefined} className={`flex min-w-0 flex-col gap-1${wide ? ' col-span-full' : ''}`}>
      {content}
    </div>
  )
}
