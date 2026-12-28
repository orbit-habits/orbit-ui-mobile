'use client'

import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Band } from '@/components/kit/band'
import { HabitMark } from '@/components/kit/habit-mark'
import { ShieldAlert } from '@/components/ui/icons'
import { bandOutcomes, formatPreviewMeta, type BandOutcome } from '@orbit/shared/chat'
import { PreviewItemTitle } from './preview-item-title'
import type { PendingOperationCardRenderers } from './shared-pending-operation-card'

type Frame = Parameters<PendingOperationCardRenderers['blockFrame']>[0]
type FrameItem = Frame['items'][number]
const ARROW = ' → '

/** The name of a change, with its emoji, its detail and the rename control. The row meta stays with the caller. */
export function previewTitleOf(item: FrameItem, withMeta: boolean): ReactNode {
  if (typeof item.label !== 'string' || item.id === 'remaining') return item.label
  return <PreviewItemTitle key={item.id} title={item.label} meta={withMeta ? item.meta : undefined} detail={item.detail} icon={item.icon} habit={item.habit} rename={item.rename} proposed={item.proposed} />
}

function Outcome({ item }: Readonly<{ item: FrameItem }>) {
  const lines = item.lines ?? [{ after: item.meta }]
  if (lines.length === 1 && !lines[0]!.before && !item.editedLabel) return <strong data-preview-item-meta="">{formatPreviewMeta(lines[0]!.after)}</strong>
  return <div data-preview-item-meta="" className="grid gap-1">
    {item.editedLabel ? <small>{item.editedLabel}</small> : null}
    {lines.map((line, index) => <Fragment key={index}>
      {line.before ? <><s>{formatPreviewMeta(line.before)}</s><span className="sr-only">{ARROW}</span></> : null}
      <strong>{line.renames && item.icon ? `${item.icon} ` : ''}{formatPreviewMeta(line.after)}</strong>
    </Fragment>)}
  </div>
}

function Stays({ item }: Readonly<{ item: FrameItem }>) {
  return <div data-depth={item.depth} data-stays="" className="cv-change cv-stay">
    {item.meta ? <small>{item.meta}</small> : null}
    <div><HabitMark emoji={item.icon} title={typeof item.label === 'string' ? item.label : ''} size="small" /><span>{item.label}</span></div>
  </div>
}

function Change({ item, frame, outcome }: Readonly<{ item: FrameItem; frame: Frame; outcome: BandOutcome }>) {
  const irreversibleLabel = frame.irreversibleLabel
  return <fieldset role={item.proposed ? undefined : 'presentation'} aria-label={item.proposed ? frame.proposedLabel : undefined} data-proposed={item.proposed ? '' : undefined} data-depth={item.depth} className="cv-change m-0 grid min-w-0 gap-1 border-0 p-0">
    {item.groupHeading ? <h4 className="cv-group">{item.groupHeading}</h4> : null}
    {outcome === 'lead' ? <Outcome item={item} /> : null}
    {item.named ? null : <div className="flex items-center gap-2"><div className="min-w-0 flex-1 text-[15px]">{previewTitleOf(item, outcome === 'small')}</div>{item.control}</div>}
    {outcome === 'large' ? <Outcome item={item} /> : null}
    {item.irreversible && irreversibleLabel ? <small className="flex items-center gap-1"><ShieldAlert aria-hidden="true" size={16} strokeWidth={2} />{irreversibleLabel}</small> : null}
    {item.body ? <div>{item.body}</div> : null}
  </fieldset>
}

function Title({ frame }: Readonly<{ frame: Frame }>) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => { if (frame.focusTitleOnMount) ref.current?.focus({ preventScroll: true }) }, [frame.focusTitleOnMount])
  return <span ref={ref} role="heading" aria-level={3} tabIndex={frame.focusTitleOnMount ? -1 : undefined} className="outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2">{frame.title}</span>
}

/** A change that waits for a yes crosses the screen as a band: the old value struck out, the new one large, and the two answers below. */
export function PendingBand({ frame, framed }: Readonly<{ frame: Frame; framed: ReactNode }>) {
  const tf = useTranslations('blockFrame')
  const waiting = (frame.state === 'resting' || frame.state === 'acting') && frame.items.length > 0 && frame.items.every((item) => item.status === undefined)
  if (!waiting) return framed
  const irreversible = frame.items.some((item) => item.irreversible)
  const outcomes = bandOutcomes(frame.items)
  return <div data-conversation-block="" data-state={frame.state} aria-busy={frame.state === 'acting' || undefined} className="contents"><Band note={<Title frame={frame} />} ways={frame.actions == null ? null : <fieldset data-action-row="" className="contents" disabled={frame.state === 'acting'}>{frame.actions}</fieldset>}>
    <div className="grid gap-3">
      {frame.items.map((item, index) => item.stays ? <Stays key={item.id} item={item} /> : <Change key={item.id} item={item} frame={frame} outcome={outcomes[index]!} />)}
      {irreversible && frame.confirmNote ? <small>{frame.confirmNote}</small> : null}
      {frame.body}
      {frame.state === 'acting' ? <small role="status">{tf('status.acting')}</small> : null}
    </div>
  </Band></div>
}
