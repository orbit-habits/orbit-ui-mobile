'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { AnswerBlockController, answerUsesQuickOptions, getAnswerBlockView, type AnswerBlockProps, type AnswerBlockView, type AnswerBlockState, type AnswerTranslator } from '@orbit/shared/chat'
import { BlockFrame } from '@/components/ui/block-frame'
import { RadioGroup } from '@/components/ui/radio-group'
import { RadioRow } from '@/components/ui/select-check'
import { CheckRow } from '@/components/ui/check-row'
import { HabitCheck } from '@/components/habits/habit-check'
import { HabitBlockRow } from './habit-block-row'
import { IconButton } from '@/components/ui/icon-button'
import { Proposed } from '@/components/ui/proposed'
import { Input } from '@/components/ui/input'
import { OptionCard } from '@/components/ui/option-card'
import { useFlag } from '@/hooks/use-flag'
import { Check, Lock, ArrowUp } from '@/components/ui/icons'
import { blockDesktopWebReload } from '@/lib/web-reload-state'
import { focusComposerInput } from '@/lib/focus-composer'
import { focusMovedAwayFrom } from '@/lib/focus-moved-away'

type AnswerContentProps = Readonly<{
  view: AnswerBlockView
  state: AnswerBlockState
  controller: AnswerBlockController
  submit: () => Promise<void>
}>

function AnswerOptions({ view, controller }: Pick<AnswerContentProps, 'view' | 'controller'>) {
  return view.options.map(option => view.single
    ? <RadioRow selection hideMeta wrapLabel key={option.id} label={option.label} description={option.description}
        meta={option.position} selected={option.selected} onSelect={() => controller.select(option.id)}
        {...(view.disabled ? { disabled: true as const, reasonScope: 'group' as const } : { disabled: false as const })} />
    : <Proposed appearance="plain" key={option.id} proposed={option.proposed} scope="row" label={view.proposedLabel} inset keepMounted>
        {option.personal ? <HabitBlockRow proposed={option.proposed} title={option.label} meta={option.description} expanded={option.expanded}
          onOpen={() => controller.toggleExpanded(option.id)} control={<button type="button" role="checkbox" aria-label={option.label} aria-checked={option.selected} disabled={view.disabled} data-habit-row-control="check" className="press-hit-layer grid size-[48px] shrink-0 rounded-[12px] transition-[scale] duration-[var(--dur-press)] ease-[var(--ease-out)] motion-safe:active:scale-[0.96] place-items-center border-0 bg-transparent disabled:opacity-60" onClick={() => controller.check(option.id, !option.selected)}><HabitCheck status={option.selected ? 'done' : 'empty'} /></button>} />
          : <CheckRow selection wrapLabel label={option.label} description={option.description} checked={option.selected} disabled={view.disabled} onChange={checked => controller.check(option.id, checked)} />}
      </Proposed>)
}

function AnswerQuickOptions({ view, controller }: Pick<AnswerContentProps, 'view' | 'controller'>) {
  return <fieldset aria-label={view.title} data-option-group="" className="grid min-w-0 grid-cols-1 lg:grid-cols-2 gap-3">
    {view.options.map(option => <OptionCard key={option.id} personal={option.personal} label={option.label} selected={option.selected} disabled={view.disabled}
      onSelect={() => view.single ? controller.select(option.id) : controller.check(option.id, !option.selected)} />)}
  </fieldset>
}

function AnswerBody({ view, state, controller, submit }: AnswerContentProps) {
  const quickOptions = useFlag('orbit_guided_flows') && answerUsesQuickOptions(view)
  return <div className="flex min-w-0 flex-col gap-4">
    {quickOptions ? <AnswerQuickOptions view={view} controller={controller} /> : view.single ? <RadioGroup aria-label={view.title} onKeyDown={event => {
      if (event.key === 'Enter' && state.selectedIds.length) { event.preventDefault(); void submit() }
    }}><AnswerOptions view={view} controller={controller} /></RadioGroup> : <fieldset className="min-w-0" aria-label={view.title}><AnswerOptions view={view} controller={controller} /></fieldset>}
    {view.freeTextLabel ? <Input label={view.freeTextLabel} value={state.freeText} onChange={controller.setFreeText} maxLength={500} disabled={view.disabled} onSubmit={() => void submit()} /> : null}
  </div>
}

function AnswerSubmit({ view, submit }: Pick<AnswerContentProps, 'view' | 'submit'>) {
  return <div className="flex w-full min-w-0 flex-col items-end gap-2">
    <IconButton label={view.submitLabel} loading={view.acting} disabled={view.submitDisabled} onClick={() => void submit()}><ArrowUp size={20} aria-hidden="true" /></IconButton>
    <p aria-live="polite" aria-atomic="true" role={view.statusError ? 'alert' : 'status'} className={view.statusError ? "text-sm text-[var(--status-bad-text)]" : "text-sm text-[var(--fg-3)]"}>{view.status}</p>
  </div>
}

function TerminalAnswer({ text, answered, focus }: Readonly<{ text: string; answered: boolean; focus: boolean }>) {
  const focusLine = useCallback((element: HTMLParagraphElement | null) => {
    if (element && focus) element.focus({ preventScroll: true })
  }, [focus])
  const Glyph = answered ? Check : Lock
  return <p tabIndex={-1} ref={focusLine} className="flex min-w-0 items-start gap-2 text-sm text-[var(--fg-3)]" style={{ outlineWidth: 0 }}>
    <Glyph data-closed-glyph={answered ? 'check' : 'lock'} aria-hidden="true" size={20} strokeWidth={1.5} className="shrink-0" />
    <span className="min-w-0 break-words">{text}</span>
  </p>
}

function closeHandler(closable: boolean, props: AnswerBlockProps, controller: AnswerBlockController, t: AnswerTranslator): (() => void) | undefined {
  if (!closable) return undefined
  return () => { void controller.close(props, t); focusComposerInput() }
}

export function AnswerBlock(props: AnswerBlockProps) {
  const locale = useLocale()
  const t = useTranslations('chat.choice')
  const [controller] = useState(() => new AnswerBlockController())
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const view = getAnswerBlockView(props, state, t)
  const root = useRef<HTMLDivElement>(null)
  const submit = () => controller.submit(props, t, locale, focusMovedAwayFrom(root))
  const pendingAnswer = state.acting || (!view.closed && (state.selectedIds.length > 0 || state.freeText.length > 0))
  useEffect(() => {
    if (pendingAnswer) return blockDesktopWebReload()
  }, [pendingAnswer])

  return <div ref={root} className="min-w-0" data-answer-block={props.definition.kind}>
    {view.closed ? <TerminalAnswer text={view.closed} answered={view.answered} focus={controller.focusWhenClosed} /> : <BlockFrame state={view.acting ? 'acting' : 'resting'} title={view.title} wrapTitle items={[]}
      onClose={closeHandler(view.closable, props, controller, t)} closeDisabled={view.closeDisabled}
      body={<AnswerBody view={view} state={state} controller={controller} submit={submit} />}
      actions={<AnswerSubmit view={view} submit={submit} />} />}
  </div>
}
