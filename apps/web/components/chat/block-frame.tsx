'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { BlockFrameItem, BlockFrameItemStatus, BlockFrameProps, ResolvedBlockFrameRow } from '@orbit/shared/contracts/blocks'
import { resolveBlockFrameState, resolveBlockFrameRows } from '@orbit/shared/contracts/blocks'
import { ConversationChange } from '@/components/chat/conversation-motion'
import { useConversationMotion } from '@/hooks/use-conversation-motion'
import { IconButton } from '@/components/ui/icon-button'
import { Check, Pencil, RefreshCw, ShieldAlert, X, XCircle } from '@/components/ui/icons'
import { Proposed } from '@/components/ui/proposed'
import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { Skeleton } from '@/components/ui/skeleton'
import { ActionRow } from '@/components/ui/action-row'
import './chat.css'

function State({ status, label }: Readonly<{ status: BlockFrameItemStatus; label: string }>) {
  const Glyph = status === 'done' ? Check : status === 'failed' ? XCircle : RefreshCw
  return <span className="cv-state" data-glyph={status}><Glyph aria-hidden="true" size={16} strokeWidth={2} />{label}</span>
}

function RowWords({ item, irreversibleLabel }: Readonly<{ item: BlockFrameItem; irreversibleLabel?: string }>) {
  return <div className="cv-row-words">
    <div className="cv-row-label" data-proposed={item.proposed ? '' : undefined}>{item.label}</div>
    {item.meta ? <div className="cv-row-meta">{item.meta}</div> : null}
    {item.irreversible && irreversibleLabel ? <div className="cv-row-meta flex items-center gap-1"><ShieldAlert aria-hidden="true" size={16} strokeWidth={2} /><span>{irreversibleLabel}</span></div> : null}
  </div>
}

function FrameRow(props: ResolvedBlockFrameRow) {
  const { item, frameState, statusLabel, onEditItem } = props
  const status = frameState === 'acting' ? 'acting' : item.status
  const editable = status == null && frameState !== 'stale' && item.editable !== false
  return <>
    {item.groupHeading ? <h4 className="cv-group">{item.groupHeading}</h4> : null}
    <Proposed appearance="plain" proposed={item.proposed === true} scope="row" label={props.proposedLabel ?? ''} keepMounted>
    <div className="cv-row" data-status={status} data-proposed={item.proposed ? '' : undefined} data-indented={item.indented}>
      <RowWords item={item} irreversibleLabel={props.irreversibleLabel} />
      <div className="cv-row-end">
        {item.control}
        {editable && onEditItem && props.editLabel ? <button type="button" aria-label={props.editLabel} className="grid size-[var(--touch-min)] place-items-center text-[var(--fg-3)]" onClick={() => onEditItem(item.id)}><Pencil aria-hidden="true" size={16} strokeWidth={2} /></button> : null}
        {status && statusLabel ? <State status={status} label={statusLabel} /> : null}
      </div>
    </div>
    {item.body ? <div>{item.body}</div> : null}
    </Proposed>
  </>
}

function Loading({ rows, hasActions }: Readonly<{ rows: number; hasActions: boolean }>) {
  return <>
    <div className="grid gap-2" data-loading-skeleton="">{Array.from({ length: rows }, (_, index) => <div className="flex min-h-[50px] items-center gap-3" key={index}><span className="h-4 flex-1"><Skeleton variant="fill" grouped /></span><span className="size-5"><Skeleton variant="fill" grouped /></span></div>)}</div>
    {hasActions ? <div className="h-[var(--touch-min)] w-28"><Skeleton variant="fill" grouped /></div> : null}
  </>
}

function Footer({ frameProps, canRenderActions, hasIrreversibleItem }: Readonly<{ frameProps: Readonly<BlockFrameProps>; canRenderActions: boolean; hasIrreversibleItem: boolean }>) {
  const t = useTranslations('blockFrame')
  if (frameProps.state === 'stale') {
    if (!frameProps.onRefresh && !frameProps.staleActions) return null
    return <ActionRow>
      {frameProps.onRefresh ? <IconButton label={frameProps.refreshLabel ?? t('refresh')} onClick={frameProps.onRefresh}><RefreshCw size={20} strokeWidth={2} aria-hidden="true" /></IconButton> : null}
      {frameProps.staleActions}
    </ActionRow>
  }
  if (!hasIrreversibleItem && (!canRenderActions || frameProps.actions == null)) return null
  return <div className="grid gap-2" data-action-row="">
    {hasIrreversibleItem && frameProps.confirmNote ? <p className="cv-note">{frameProps.confirmNote}</p> : null}
    {canRenderActions && frameProps.actions != null ? <fieldset className="contents" disabled={frameProps.state === 'acting'}><ActionRow>{frameProps.actions}</ActionRow></fieldset> : null}
  </div>
}

function frameTitle(props: Readonly<BlockFrameProps>, onClampedChange: (clamped: boolean) => void) {
  if (props.titleContent) return props.titleContent
  return props.titleMode === 'typed' ? <PersonalText onClampedChange={onClampedChange}>{props.title}</PersonalText> : props.title
}

/** A block of the conversation: its name as a note, its rows in one straight column and its ways below. It has no box. */
export function BlockFrame(props: Readonly<BlockFrameProps>) {
  const configuration = useConversationMotion()
  const t = useTranslations('chat.question')
  const tf = useTranslations('blockFrame')
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [clamped, setClamped] = useState(false)
  useEffect(() => { if (props.focusTitleOnMount) titleRef.current?.focus({ preventScroll: true }) }, [props.focusTitleOnMount])
  const { missingLabels, hasIrreversibleItem, canRenderActions } = resolveBlockFrameState(props)
  if (process.env.NODE_ENV !== 'production' && missingLabels.length > 0) throw new Error(`Missing BlockFrame props: ${missingLabels.join(', ')}`)
  const labels = { done: tf('status.done'), acting: tf('status.acting'), failed: tf('status.failed') }
  const typed = props.titleMode === 'typed'
  return <motion.section data-conversation-block="" layout={configuration.changeDuration > 0 ? 'size' : false}
    transition={{ duration: configuration.changeDuration / 1000, ease: configuration.easing }}
    className="cv-block" data-state={props.state} aria-busy={props.state === 'acting' || undefined}>
    <header>
      <h3 ref={titleRef} tabIndex={props.focusTitleOnMount ? -1 : undefined}>{frameTitle(props, setClamped)}</h3>
      {props.count !== null && (props.count !== undefined || props.items.length > 0) ? <span className="cv-count">{props.count ?? props.items.length}</span> : null}
      {typed ? <PersonalTextDetails iconOnly clamped={clamped}>{props.title}</PersonalTextDetails> : null}
      {props.onClose ? <IconButton label={t('close')} disabled={props.closeDisabled} onClick={props.onClose}><X size={20} strokeWidth={2} aria-hidden="true" /></IconButton> : null}
    </header>
    <ConversationChange changeKey={`${props.state}:${props.title}`} className="grid gap-3">
      <p role={props.items.length > 0 || props.state === 'stale' ? 'status' : undefined} aria-live={props.items.length > 0 || props.state === 'stale' ? 'polite' : undefined} className={props.state === 'stale' ? 'cv-note' : 'sr-only'}>{props.state === 'stale' ? props.staleMessage : ''}</p>
      {props.state === 'loading' ? <Loading rows={props.items.length} hasActions={canRenderActions && props.actions != null} /> : <>
        {props.body}
        {props.items.length > 0 ? <div aria-live="polite" className="cv-rows">{resolveBlockFrameRows(props, labels).map((row) => <Fragment key={row.item.id}><FrameRow {...row} /></Fragment>)}</div> : null}
        <Footer frameProps={props} canRenderActions={canRenderActions} hasIrreversibleItem={hasIrreversibleItem} />
      </>}
    </ConversationChange>
  </motion.section>
}
