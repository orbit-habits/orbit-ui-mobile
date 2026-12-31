'use client'

import { motion } from 'motion/react'
import { useConversationMotion } from '@/hooks/use-conversation-motion'
import { useConversationComposerId } from './conversation-composer-motion'


import { TypedTextarea } from '@/components/ui/typed-textarea'
import { PersonalText } from '@/components/ui/personal-text'

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ClipboardEventHandler } from 'react'
import { flushSync } from 'react-dom'
import {
  type ComposerAttachWords,
  type ComposerAttachment,
  type ComposerProps,
  type ComposerVoiceWords,
} from '@orbit/shared/contracts/composer'
import { subscribeComposerRecordingTime } from '@orbit/shared/hooks'
import { INTERACTION_FILL_CLEARANCE } from '@orbit/shared/theme'
import { fittingWays, isComposerEditable, buildComposerPrimaryControl, buildComposerControls, selectComposerAction, submitComposerFromKeyboard } from '@orbit/shared/chat'
import { ArrowUp, FileText, Image as ImageIcon, Mic, Plus, RefreshCw, Square, X } from '@/components/ui/icons'
import { VoiceWaveform } from './voice-waveform'
import { IconButton } from '@/components/ui/icon-button'
import * as Menu from '@/components/ui/dropdown-menu'
import { Sheet } from '@/components/ui/sheet'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { getAccountGeneration, subscribeToAccountGeneration } from '@/lib/session-epoch'
import { revealFocusedControl } from '@/lib/focus-scroll'

type WebComposerProps = ComposerProps & {
  onPaste?: ClipboardEventHandler<HTMLTextAreaElement>
  inputId?: string
  inputSelection?: { start: number; end: number }
  autoFocus?: boolean
  keepsKeyboardClosed?: boolean
  suggestionLayout?: 'list' | 'line'
}

function AttachmentIcon({ kind }: Readonly<Pick<ComposerAttachment, 'kind'>>) {
  return kind === 'image' ? (
    <ImageIcon size={20} strokeWidth={2} aria-hidden="true" />
  ) : (
    <FileText size={20} strokeWidth={2} aria-hidden="true" />
  )
}

function AttachmentTray({
  attachments,
  words,
  onRemove,
}: Readonly<{
  attachments: readonly ComposerAttachment[]
  words: ComposerAttachWords
  onRemove: (id: string) => void
}>) {
  const [selectedName, setSelectedName] = useState<string | null>(null)
  return <>
    <div aria-label={words.trayLabel} className="flex flex-col gap-2" role="list">
      {attachments.map((attachment) => (
        <div
          key={attachment.id}
          data-attachment-kind={attachment.kind}
          className="flex min-h-[46px] items-center gap-3 text-[var(--fg-1)]"
          role="listitem"
        >
          <AttachmentIcon kind={attachment.kind} />
          <button type="button" aria-label={attachment.name} onClick={() => setSelectedName(attachment.name)}
            className="min-h-[48px] min-w-0 flex-1 rounded-lg border-0 bg-transparent py-2 text-start text-sm text-[var(--fg-2)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]">
            <PersonalText>{attachment.name}</PersonalText>
          </button>
          <button
            type="button"
            aria-label={words.remove(attachment.name)}
            onClick={() => onRemove(attachment.id)}
            className="flex w-[48px] min-h-[48px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-[var(--fg-3)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]"
          >
            <X size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
    {selectedName ? <Sheet title={words.trayLabel} onClose={() => setSelectedName(null)}>
      <PersonalText expanded size="base" tone="fg1">{selectedName}</PersonalText>
    </Sheet> : null}
  </>
}

const SUGGESTION_GAP = 8

function SuggestionStrip({ suggestions: all, label, layout: arrangement = 'line' }: Readonly<Pick<ComposerProps, 'suggestions'> & { label: string; layout?: 'list' | 'line' }>) {
  const suggestions = arrangement === 'list' ? all.slice(0, 3) : all
  const drawnChips = suggestions.map(({ id, label: words }) => `${id} ${words}`).join('\n')
  const layoutRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState({ availableWidth: 0, shown: Number.MAX_SAFE_INTEGER })
  useLayoutEffect(() => {
    const host = layoutRef.current!
    const observer = new ResizeObserver(() => {
      const availableWidth = host.getBoundingClientRect().width
      const chipWidths = [...host.querySelectorAll<HTMLElement>('[data-suggestion-content]')].map(content => {
        const buttonStyle = getComputedStyle(content.parentElement!)
        return content.getBoundingClientRect().width + Number.parseFloat(buttonStyle.paddingInlineStart) + Number.parseFloat(buttonStyle.paddingInlineEnd)
      })
      const shown = fittingWays(chipWidths, availableWidth > 0 ? availableWidth : Number.POSITIVE_INFINITY, SUGGESTION_GAP)
      const next = { availableWidth, shown }
      // WHY: the size comes before the paint, so the first picture holds only the suggestions that fit. https://react.dev/reference/react-dom/flushSync
      flushSync(() => setLayout(previous => previous.availableWidth === next.availableWidth && previous.shown === next.shown ? previous : next))
    })
    observer.observe(host)
    host.querySelectorAll('[data-suggestion-content]').forEach(content => observer.observe(content))
    return () => observer.disconnect()
  }, [drawnChips])
  const maxWidth = layout.availableWidth > 0 ? layout.availableWidth : undefined
  return (
    <div ref={layoutRef} data-composer-suggestion-row className="min-w-0">
      <fieldset
        aria-label={label}
        data-focus-inset=""
        onFocusCapture={revealFocusedControl}
        style={{ gap: SUGGESTION_GAP }}
        className={arrangement === 'list' ? 'flex min-w-0 flex-col items-start' : 'relative flex min-w-0 items-start overflow-hidden'}
      >
        {suggestions.map((suggestion, index) => (
          <button
            key={suggestion.id}
            {...(arrangement === 'list' || index < layout.shown ? {} : { inert: true, 'aria-hidden': true, tabIndex: -1 })}
            type="button"
            aria-label={suggestion.label}
            style={arrangement === 'list' ? undefined : { maxWidth }}
            onClick={(event) => {
              const root = event.currentTarget.closest('[data-composer-root]')
              if (root instanceof HTMLElement) root.focus()
              suggestion.onSelect()
            }}
            className={`${arrangement === 'list' || index < layout.shown ? '' : 'invisible absolute pointer-events-none '}k-tool k-press ${arrangement === 'list' ? '' : 'shrink-0'}`}
          >
            <span data-suggestion-content className="flex min-w-0 items-start gap-[8px]">
              <span className="min-w-0"><span data-suggestion-label>{suggestion.label}</span></span>
            </span>
          </button>
        ))}
      </fieldset>
    </div>
  )
}

export function RecordingTimer() {
  const [elapsed, setElapsed] = useState('00:00')
  useEffect(() => subscribeComposerRecordingTime(setElapsed), [])
  return <span role="timer" aria-live="off" className="shrink-0 text-sm font-medium tabular-nums text-[var(--fg-2)]">{elapsed}</span>
}

function VoiceStatus({ state, words }: Readonly<{ state: 'recording' | 'transcribing'; words: ComposerVoiceWords }>) {
  const recording = state === 'recording'
  return (
    <div data-composer-voice-row role="group" aria-label={recording ? words.recording : words.transcribing} className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 ps-2 pe-1">
      {recording ? <><VoiceWaveform /><RecordingTimer /></> : <span data-composer-voice-word className="min-w-0 text-sm text-[var(--fg-2)]">{words.transcribing}</span>}
    </div>
  )
}

function handleSendKeyDown(event: import('react').KeyboardEvent<HTMLTextAreaElement>, props: ComposerProps) {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
  event.preventDefault()
  submitComposerFromKeyboard(props)
}

function ComposerStatus({ props }: Readonly<{ props: WebComposerProps }>) {
  if (props.state === 'offline' && !props.limitReason) return null
  if (props.state === 'atLimit' || props.state === 'offline') {
    return (
      <div className="flex flex-col gap-2">
        <p className="m-0 min-h-[var(--touch-min)] text-sm leading-5 text-[var(--fg-2)]">{props.limitReason}</p>
        {props.limitRecovery}
      </div>
    )
  }
  if (props.state === 'recording' || props.state === 'transcribing') {
    return props.words.offlineReason ? <p role="status" className="m-0 text-sm leading-5 text-[var(--fg-2)]">{props.words.offlineReason}</p> : null
  }
  if (props.state === 'sending' || props.suggestions.length === 0) return null
  return <SuggestionStrip suggestions={props.suggestions} label={props.words.suggestionsLabel} layout={props.suggestionLayout} />
}

function VoiceAnnouncement({ props }: Readonly<{ props: ComposerProps }>) {
  const word = props.state === 'recording' || props.state === 'transcribing' ? props.voiceWords[props.state] : ''
  return <span data-composer-voice-announcement aria-live="polite" aria-atomic="true" className="sr-only">{word}</span>
}

function AllowanceStatus({ props }: Readonly<{ props: ComposerProps & { suggestionLayout?: 'list' | 'line' } }>) {
  const atLimit = props.state === 'atLimit'
  const withSuggestions = props.state === 'idle' && props.suggestions.length > 0
  return <div data-composer-status-slot className="grid min-h-[96px] min-w-0 gap-2">
    <div aria-hidden={!atLimit || undefined}
      className={`col-start-1 row-start-1 flex min-w-0 flex-col gap-2 ${atLimit ? '' : 'invisible'}`}>
      <p data-composer-allowance-reason className="m-0 min-h-[var(--touch-min)] text-sm leading-5 text-[var(--fg-2)]">
        {atLimit ? props.limitReason : props.allowanceReason}
      </p>
      <p data-composer-renewal className="m-0 text-sm leading-5 text-[var(--fg-2)]">{props.renewalHint}</p>
    </div>
    {!atLimit ? <div className="col-start-1 row-start-1 flex min-w-0 flex-col gap-2 self-start">
      {withSuggestions ? <SuggestionStrip suggestions={props.suggestions} label={props.words.suggestionsLabel} layout={props.suggestionLayout} /> : null}
      {props.usageMessage ? <p data-composer-usage className="m-0 t-meta leading-[1.4]">{props.usageMessage}</p> : null}
      {!withSuggestions ? <p className="m-0 text-sm leading-5 text-[var(--fg-2)]">{props.renewalHint}</p> : null}
    </div> : null}
    {atLimit ? props.limitRecovery : null}
  </div>
}

function ComposerControls({ props, onPaste, onClear }: Readonly<{ props: WebComposerProps; onPaste?: () => void; onClear?: () => void }>) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const anchorRef = useRef<HTMLButtonElement>(null)
  const { disabled, label, items: defaultItems } = buildComposerControls(props)
  const textAction = onClear ? { id: 'clear', label: props.words.clear, icon: 'x' }
    : onPaste ? { id: 'paste', label: props.words.paste, icon: 'clipboard' } : null
  const items = textAction ? [textAction, ...defaultItems] : defaultItems
  if (items.length === 0) return null
  return <Menu.Root open={open && !disabled} onOpenChange={setOpen}><div data-composer-controls className="flex shrink-0 items-center">
    <Menu.Trigger asChild disabled={disabled}><button ref={anchorRef} type="button" aria-label={label}
      aria-haspopup="menu" aria-controls={open && !disabled ? menuId : undefined}
      aria-expanded={open && !disabled}
      disabled={disabled}
      className="flex w-[48px] min-h-[48px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] disabled:opacity-40">
      <Plus size={20} strokeWidth={2} aria-hidden="true" className="text-[var(--fg-3)]" />
    </button></Menu.Trigger>
    <Menu.Content id={menuId} title={props.words.actions} items={items} onSelect={id => { if (id === 'clear') onClear?.(); else if (id === 'paste') onPaste?.(); else selectComposerAction(props, id) }} />
  </div></Menu.Root>
}

function subscribeClipboardAvailability() { return () => {} }

function ComposerTextControls({ props, onPasteText, onClear }: Readonly<{ props: ComposerProps; onPasteText: (text: string) => void; onClear: () => void }>) {
  const available = useSyncExternalStore(subscribeClipboardAvailability,
    () => typeof navigator !== 'undefined' && 'clipboard' in navigator && typeof navigator.clipboard.readText === 'function', () => false)
  const canClear = props.state === 'idle' && props.value.length > 0
  const canPaste = props.state === 'idle' && props.value.length === 0 && available
  const accountGeneration = useSyncExternalStore(subscribeToAccountGeneration, getAccountGeneration, getAccountGeneration)
  const clipboardScope = useRef({ active: false, pending: false })
  useEffect(() => {
    const scope = { active: true, pending: false }
    clipboardScope.current = scope
    return () => { scope.active = false }
  }, [props.state, props.value, accountGeneration])
  async function pasteMessage() {
    const scope = clipboardScope.current
    const { isAuthenticated, user } = useAuthStore.getState()
    const accountId = user?.userId
    if (scope.pending) return
    scope.pending = true
    try {
      const text = await navigator.clipboard.readText()
      const session = useAuthStore.getState()
      if (!scope.active || accountGeneration !== getAccountGeneration()
        || session.isAuthenticated !== isAuthenticated || session.user?.userId !== accountId) return
      if (text.length === 0) useAppToastStore.getState().showInfo(props.words.nothingToPaste)
      else onPasteText(text)
    } catch {
      return
    } finally { scope.pending = false }
  }
  return <div data-composer-text-controls style={{ gap: INTERACTION_FILL_CLEARANCE }} className="flex min-w-12 min-h-12 shrink-0 items-end">
  <ComposerControls props={props} onPaste={canPaste ? () => void pasteMessage() : undefined}
    onClear={canClear ? onClear : undefined} />
  </div>
}

const composerInputMetrics = 'px-0 py-3 text-base'

function ComposerPrimaryControl({ props, inputRef }: Readonly<{ props: ComposerProps; inputRef: React.RefObject<HTMLTextAreaElement | null> }>) {
  const action = buildComposerPrimaryControl(props)
  if (action.kind === 'retry') return <IconButton label={action.label} onClick={() => { inputRef.current?.focus(); action.onSelect() }}><RefreshCw size={20} strokeWidth={2} aria-hidden="true" /></IconButton>
  const isSend = action.kind === 'send'
  const color = action.accented ? 'var(--fg-on-primary)' : 'var(--fg-3)'
  return <button type="button" aria-label={action.label} title={isSend ? undefined : action.label}
    data-accent={isSend && action.accented ? '' : undefined}
    data-composer-microphone={action.kind === 'microphone' ? '' : undefined}
    data-focus-on-primary={action.accented ? '' : undefined}
    disabled={action.disabled} onClick={() => {
      if (isSend && !action.disabled) inputRef.current?.focus()
      action.onSelect()
    }}
    className={`relative flex w-[48px] min-h-12 shrink-0 items-center justify-center overflow-hidden rounded-full border-0 ease-[var(--ease-standard)] duration-[var(--dur-hover-control)] disabled:cursor-not-allowed ${isSend ? 'transition-[background-color,opacity]' : 'transition-[background-color]'} ${!isSend || props.state !== 'sending' ? 'disabled:opacity-40' : ''} ${action.accented ? 'bg-[var(--primary)] enabled:hover:bg-[var(--primary-hover)] enabled:active:bg-[var(--primary-pressed)]' : isSend ? 'bg-[var(--bg-well)]' : 'bg-transparent enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)]'}`}>
    {isSend ? <ArrowUp size={20} strokeWidth={2} color={color} aria-hidden="true" />
      : action.kind === 'stop' ? <Square size={16} fill={color} color={color} aria-hidden="true" /> : <Mic size={20} strokeWidth={2} color={color} aria-hidden="true" />}
  </button>
}

function ComposerInputRow({ props }: Readonly<{ props: WebComposerProps }>) {
  const configuration = useConversationMotion()
  const composerId = useConversationComposerId()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const inputLabel = props.words.inputLabel ?? props.words.placeholder
  const pasteFocus = useRef<string | null>(null)
  useEffect(() => {
    if (pasteFocus.current === null || props.value !== pasteFocus.current || props.state !== 'idle') return
    const end = pasteFocus.current.length
    pasteFocus.current = null
    inputRef.current?.focus()
    inputRef.current?.setSelectionRange(end, end)
  }, [props.value, props.state])
  useEffect(() => {
    if (!props.inputSelection) return
    inputRef.current?.focus()
    inputRef.current?.setSelectionRange(props.inputSelection.start, props.inputSelection.end)
  }, [props.inputSelection])
  const { state } = props
  const { placeholder, placeholderShort } = props.words
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    function updatePlaceholder() {
      const style = getComputedStyle(input!)
      const availableWidth = input!.clientWidth - Number.parseFloat(style.paddingInlineStart) - Number.parseFloat(style.paddingInlineEnd)
      const context = availableWidth > 0 ? document.createElement('canvas').getContext('2d') : null
      if (!context) return
      context.font = style.font
      context.letterSpacing = style.letterSpacing
      const fits = (text: string) => context.measureText(text).width <= availableWidth
      const largeText = parseFloat(style.fontSize) > 16 * 1.3
      if (largeText || fits(placeholder)) input!.placeholder = placeholder
      else input!.placeholder = placeholderShort && fits(placeholderShort) ? placeholderShort : state === 'offline' || state === 'atLimit' ? '' : placeholder
    }
    const observer = new ResizeObserver(updatePlaceholder)
    observer.observe(input)
    document.fonts.addEventListener('loadingdone', updatePlaceholder)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', updatePlaceholder)
    }
  }, [state, placeholder, placeholderShort])
  const inputDisabled = !isComposerEditable(props.state)
  const isRecording = props.state === 'recording'
  const isTranscribing = props.state === 'transcribing'
  function clearMessage() { props.onChangeValue(''); inputRef.current?.focus() }

  return (
    <motion.div layout={configuration.changeDuration > 0}
      layoutId={configuration.changeDuration > 0 && composerId && (props.onOpenConversation || props.autoFocus) ? composerId : undefined}
      transition={{ duration: configuration.changeDuration / 1000, ease: configuration.easing }}
      data-composer-input-row data-focus-perimeter="" className={`flex flex-nowrap justify-end min-h-[52px] min-w-0 items-end border-0 ${props.onOpenConversation && !props.autoFocus ? 'border-t-[1.5px]' : 'border-b-[1.5px]'} border-solid border-[var(--fg-1)] bg-transparent has-[textarea:focus-visible]:border-[var(--primary-text)] [&_button:focus-visible]:outline-2 [&_button:focus-visible]:-outline-offset-2 [&_button:focus-visible]:outline-[var(--primary)] [&_button[data-focus-on-primary]:focus-visible]:shadow-[inset_0_0_0_4px_var(--bg)] forced-colors:border-2 forced-colors:border-[CanvasText] forced-colors:has-[textarea:focus-visible]:border-[Highlight]`}>
      <motion.div layout={configuration.changeDuration > 0 ? "position" : false}
        transition={{ duration: configuration.changeDuration / 1000, ease: configuration.easing }}
        data-composer-leading-controls className="flex min-w-0 grow items-end">

        {isRecording || isTranscribing ? <VoiceStatus state={props.state} words={props.voiceWords} /> : <div data-composer-input-slot className="grid grid-cols-1 min-w-0 grow">
        <span data-composer-input-minimum aria-hidden="true" className={`pointer-events-none invisible col-start-1 row-start-1 w-max max-w-full overflow-hidden whitespace-pre ${composerInputMetrics}`}>{inputLabel}</span>
        <TypedTextarea
          ref={inputRef}
          id={props.inputId}
          rows={1}
          data-composer-input
          aria-label={inputLabel}
          disabled={inputDisabled}
          placeholder={props.words.placeholder}
          value={props.value}
          onChange={(event) => {
            props.onChangeValue(event.target.value)
            if (!(event.nativeEvent as InputEvent).isComposing) props.onOpenConversation?.()
          }}
          onCompositionEnd={props.onOpenConversation}
          onKeyDown={(event) => {
            if (props.onOpenConversation && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              props.onOpenConversation()
              return
            }
            handleSendKeyDown(event, props)
          }}
          onPaste={props.onPaste}
          onClick={props.onOpenConversation}
          // eslint-disable-next-line local/require-focus-replacement -- WHY: the composer row draws the textarea focus ring, including in forced colors.
          className={`col-start-1 row-start-1 w-0 min-w-full max-h-[calc(5lh+24px)] min-h-[48px] resize-none appearance-none border-0 bg-transparent ${composerInputMetrics} text-[var(--fg-1)] focus-visible:outline-0 placeholder:text-[var(--fg-3)] placeholder:whitespace-normal disabled:cursor-not-allowed disabled:opacity-50 [field-sizing:content] [white-space:pre-wrap] [overflow-wrap:break-word]`}
        /></div>}
      </motion.div>

      <motion.div layout={configuration.changeDuration > 0 ? "position" : false}
        transition={{ duration: configuration.changeDuration / 1000, ease: configuration.easing }}
        data-composer-trailing-controls style={{ gap: INTERACTION_FILL_CLEARANCE }} className={`flex max-w-full flex-nowrap justify-end shrink-0 items-end ${props.onOpenConversation && !props.autoFocus ? '-me-3' : ''}`}>
        <ComposerTextControls props={props} onClear={clearMessage} onPasteText={text => {
          pasteFocus.current = text
          props.onChangeValue(text)
        }} />

      <ComposerPrimaryControl props={props} inputRef={inputRef} />
      </motion.div>
    </motion.div>
  )
}

function ComposerError({ props }: Readonly<{ props: ComposerProps }>) {
  if (!props.errorMessage && !props.errorRecovery) return null
  return <div className="flex min-w-0 flex-col gap-2">
    {props.errorMessage ? <p role="alert" className="m-0 text-sm text-[var(--status-bad-text)] [overflow-wrap:anywhere]">{props.errorMessage}</p> : null}
    {props.errorRecovery ? <button type="button" onClick={props.errorRecovery.onSelect}
      className="orbit-link-action min-h-[48px] self-start border-0 bg-transparent text-sm font-medium text-[var(--fg-2)]">
      {props.errorRecovery.label}
    </button> : null}
  </div>
}

function PromptQueue({ props }: Readonly<{ props: WebComposerProps }>) {
  const [selectedPrompt, setSelectedPrompt] = useState<string | null>(null)
  return <>
      {props.queue?.items.length ? <div role="list" aria-label={props.queue.label} className="flex flex-col gap-2">
        {props.queue.items.map(prompt => <div key={prompt.id} role="listitem" className="flex min-h-12 min-w-0 items-start gap-2">
          <button type="button" aria-label={prompt.content} onClick={() => setSelectedPrompt(prompt.content)}
            className="min-h-12 min-w-0 flex-1 rounded-lg py-3 text-start text-sm text-[var(--fg-2)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]"><PersonalText>{prompt.content}</PersonalText></button>
          {props.queue?.canSend ? <button type="button" aria-label={props.queue.sendLabel(prompt.content)} onClick={() => props.queue?.onSend(prompt.id)}
            className="flex min-h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--fg-2)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]"><ArrowUp size={20} aria-hidden="true" /></button> : null}
          <button type="button" aria-label={props.queue?.removeLabel(prompt.content)} onClick={() => props.queue?.onRemove(prompt.id)}
            className="flex min-h-12 w-12 shrink-0 items-center justify-center rounded-full text-[var(--fg-2)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]"><X size={20} aria-hidden="true" /></button>
        </div>)}
      </div> : null}
      {props.queue?.pausedReason ? <p role="status" className="m-0 text-sm text-[var(--fg-2)]">{props.queue.pausedReason}</p> : null}
      {props.replyControl ? <button type="button" aria-label={props.replyControl.label} onClick={props.replyControl.onStop}
        className="flex min-h-12 items-center self-start text-sm font-medium text-[var(--fg-2)] transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:text-[var(--fg-1)] active:text-[var(--fg-1)]">{props.replyControl.label}</button> : null}
    {selectedPrompt && props.queue ? <Sheet title={props.queue.label} onClose={() => setSelectedPrompt(null)}><PersonalText expanded>{selectedPrompt}</PersonalText></Sheet> : null}
  </>
}

function ComposerContent({ props }: Readonly<{ props: WebComposerProps }>) {
  const attachments = props.attachments ?? []
  const hasAttachments = attachments.length > 0
  const showAllowanceStatus = Boolean(props.allowanceReason && props.renewalHint)
    && (props.state === 'idle' || props.state === 'sending' || props.state === 'atLimit')
  return <>
      {hasAttachments && props.attachWords && props.onAttachRemove ? (
        <AttachmentTray attachments={attachments} words={props.attachWords} onRemove={props.onAttachRemove} />
      ) : null}

      <PromptQueue props={props} />
      <ComposerError props={props} />
      {showAllowanceStatus ? <AllowanceStatus props={props} /> : <ComposerStatus props={props} />}
      <ComposerInputRow props={props} />
      {!showAllowanceStatus && props.usageMessage ? <p data-composer-usage className="m-0 t-meta leading-[1.4]">{props.usageMessage}</p> : null}
  </>
}

export function Composer(props: Readonly<WebComposerProps>) {
  const composerRef = useRef<HTMLFieldSetElement>(null)
  const inputDisabled = !isComposerEditable(props.state)
  useEffect(() => {
    if (!props.autoFocus) return
    const composer = composerRef.current
    if (props.keepsKeyboardClosed) { composer?.focus(); return }
    const input = composer?.querySelector<HTMLTextAreaElement>('[data-composer-input]:not([disabled])')
    ;(input ?? composer)?.focus()
    input?.setSelectionRange(input.value.length, input.value.length)
  }, [props.autoFocus, props.keepsKeyboardClosed])
  useEffect(() => {
    if (!props.autoFocus || props.keepsKeyboardClosed) return
    const composer = composerRef.current
    const input = composer?.querySelector<HTMLTextAreaElement>('[data-composer-input]')
    if (inputDisabled && input?.isSameNode(document.activeElement)) composer?.focus()
    else if (!inputDisabled && composer?.isSameNode(document.activeElement)) input?.focus()
  }, [inputDisabled, props.autoFocus, props.keepsKeyboardClosed])
  const attachments = props.attachments ?? []
  const hasAttachments = attachments.length > 0
  const canRetry = props.onRetry !== undefined

  return (
    <fieldset
      ref={composerRef}
      aria-busy={props.state === 'sending'}
      data-state={props.state}
      data-composer-root
      aria-label={props.words.inputLabel ?? props.words.placeholder}
      tabIndex={-1}
      data-has-attachments={hasAttachments ? '' : undefined}
      data-can-retry={canRetry ? '' : undefined}
      className="@container flex shrink-0 flex-col bg-transparent py-0 min-w-0"
    >
      <div data-composer-content="" className="flex w-full flex-col gap-3">
        <ComposerContent props={props} />
      </div>
      <VoiceAnnouncement props={props} />
    </fieldset>
  )
}
