'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { AnswerBlockController, getAnswerBlockView, type AnswerBlockProps, type AnswerBlockView, type AnswerBlockState, type AnswerTranslator } from '@orbit/shared/chat'
import { BlockFrame } from './block-frame'
import { AskStage, useAskSlot } from './ask-stage'
import { PickRows } from './pick-rows'
import { OwnWords } from './question-controls'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { Check, Lock } from '@/components/ui/icons'
import { blockDesktopWebReload } from '@/lib/web-reload-state'
import { focusComposerInput } from '@/lib/focus-composer'
import { focusMovedAwayFrom } from '@/lib/focus-moved-away'

type AnswerContentProps = Readonly<{
  view: AnswerBlockView
  state: AnswerBlockState
  controller: AnswerBlockController
  submit: () => Promise<void>
}>

function AnswerBody({ view, state, controller, submit }: AnswerContentProps) {
  const options = view.options.map(option => ({ value: option.id, label: option.label, hint: option.description, disabled: view.disabled }))
  return <fieldset className="min-w-0 cv-q border-0 p-0" onKeyDown={event => { if (view.single && event.key === 'Enter' && state.selectedIds.length && !(event.target instanceof HTMLInputElement)) { event.preventDefault(); void submit() } }}>
    {view.options.some(option => option.personal)
      ? <PickRows label={view.title} rows={view.options.map(option => ({ id: option.id, label: option.label, description: option.description, selected: option.selected, disabled: view.disabled }))} onToggle={id => controller.check(id, !state.selectedIds.includes(id))} />
      : <Answers large label={view.title} options={options} multiple={!view.single} value={view.single ? (state.selectedIds[0] ?? null) : state.selectedIds}
        onChange={id => view.single ? controller.select(id) : controller.check(id, !state.selectedIds.includes(id))} />}
    {view.freeTextLabel ? <OwnWords label={view.freeTextLabel} value={state.freeText} onChange={controller.setFreeText} onSubmit={() => void submit()} disabled={view.disabled} /> : null}
  </fieldset>
}

function AnswerSubmit({ view, submit }: Pick<AnswerContentProps, 'view' | 'submit'>) {
  return <div className="grid min-w-0 justify-items-start gap-2">
    <PillButton loading={view.acting} disabled={view.submitDisabled} onClick={() => void submit()}>{view.submitLabel}</PillButton>
    <p aria-live="polite" aria-atomic="true" role={view.statusError ? 'alert' : 'status'} className={view.statusError ? 'cv-err' : 'cv-sub'}>{view.status}</p>
  </div>
}

function TerminalAnswer({ text, answered, focus }: Readonly<{ text: string; answered: boolean; focus: boolean }>) {
  const focusLine = useCallback((element: HTMLParagraphElement | null) => {
    if (element && focus) element.focus({ preventScroll: true })
  }, [focus])
  const Glyph = answered ? Check : Lock
  return <p tabIndex={-1} ref={focusLine} className="cv-closed" style={{ outlineWidth: 0 }}>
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
  const skip = useTranslations('chat.question')('skip')
  const [controller] = useState(() => new AnswerBlockController())
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const view = getAnswerBlockView(props, state, t, locale)
  const root = useRef<HTMLDivElement>(null)
  const submit = () => controller.submit(props, t, locale, focusMovedAwayFrom(root))
  const pendingAnswer = state.acting || (!view.closed && (state.selectedIds.length > 0 || state.freeText.length > 0))
  useEffect(() => {
    if (pendingAnswer) return blockDesktopWebReload()
  }, [pendingAnswer])

  const { slot, mark } = useAskSlot()
  const onClose = closeHandler(view.closable, props, controller, t)
  const picking = view.options.some(option => option.personal)
  let content: ReactNode
  if (view.closed) content = <TerminalAnswer text={view.closed} answered={view.answered} focus={controller.focusWhenClosed} />
  else if (picking) content = <BlockFrame state={view.acting ? 'acting' : 'resting'} title={view.title} titleContent={<span className="cv-bigq">{view.title}</span>} wrapTitle items={[]} onClose={onClose} closeDisabled={view.closeDisabled}
    body={<AnswerBody view={view} state={state} controller={controller} submit={submit} />}
    actions={<AnswerSubmit view={view} submit={submit} />} />
  else content = <AskStage slot={slot} heading={view.title}
    ways={<>
      <PillButton loading={view.acting} disabled={view.submitDisabled} onClick={() => void submit()}>{view.submitLabel}</PillButton>
      {onClose ? <button type="button" className="k-quiet" disabled={view.closeDisabled} onClick={onClose}>{skip}</button> : null}
    </>}
    status={<p aria-live="polite" aria-atomic="true" role={view.statusError ? 'alert' : 'status'} className={view.statusError ? 'cv-err' : 'cv-sub'}>{view.status}</p>}>
    <AnswerBody view={view} state={state} controller={controller} submit={submit} />
  </AskStage>
  return <div ref={(element) => { root.current = element; mark(element) }} className="min-w-0" data-answer-block={props.definition.kind}>{content}</div>
}
