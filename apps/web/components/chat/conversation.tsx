'use client'

import { PlanBlock, PlanAnnouncements } from './plan-block'

import { useConversationHistory } from '@/hooks/use-conversation-history'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'

import { ConversationReveal } from './conversation-motion'



import { AskOpenContext } from './ask-stage'
import { ChatCardOperationContext } from '@/hooks/use-chat-card-operation'

import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import { useChatNavigation } from '@/hooks/use-chat-navigation'
import { useTurnActions } from '@/hooks/use-turn-actions'
import { useTranslations } from 'next-intl'
import { CHAT_GOAL_ACTION_TYPES } from '@orbit/shared/hooks'
import { unplannedToolSteps, getChatCompletionText, chatTraceLabelKey, stripChatDirectives, findPromptSlot, preparePromptTemplate, promptDisabledReason, keepsThreadAtLimit, conversationMascotState, conversationRestReason, getChatReplyState, messageAwaitsAnswer, createMessageContexts, type BlockAnswerInteraction, type MessageContext } from '@orbit/shared/chat'
import { TopBar } from '@/components/kit/top-bar'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { BigTitle } from '@/components/kit/big-title'
import { SceneSlot } from '@/components/kit/scene-slot'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import * as Menu from '@/components/ui/dropdown-menu'
import { VoiceWaveform } from '@/components/shell/voice-waveform'
import { buildComposerPrimaryControl } from '@orbit/shared/chat'
import Link from 'next/link'
import { PillButton } from '@/components/ui/pill-button'
import type { ChatMessage } from '@orbit/shared/types/chat'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import './chat.css'
import type { useChatComposer } from '@/hooks/use-chat-composer'
import { MessageBubble } from '@/components/chat/message-bubble'
import { GoalPageOverlay } from '@/components/goals/goal-page-overlay'
import { Composer, RecordingTimer } from '@/components/shell/composer'
import { Check, MoreVertical } from '@/components/ui/icons'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import { ListRow } from '@/components/ui/list-row'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { useOffline } from '@/hooks/use-offline'
import { ErrorState } from '@/components/ui/error-state'
import { Sheet } from '@/components/ui/sheet'
import { RetryWay } from '@/components/kit/ways'
import { ChatEmptyState } from './chat-empty-state'
import { followThread } from './thread-follow'
import { ProactiveAction } from './proactive-action'
import { FollowUpChips } from './follow-up-chips'

function PromptLibraryLoadFailure({ onBack, onRetry }: Readonly<{ onBack: () => void; onRetry: () => void }>) {
  const t = useTranslations()
  return <Sheet open title={t('chat.templates.title')} onClose={onBack}>
    <ErrorState message={t('chat.templates.loadError')} action={<RetryWay label={t('common.retry')} onRetry={onRetry} />} />
  </Sheet>
}

function ThinkingTrace({ steps, running }: Readonly<{
  steps: readonly { domain: string; access: string }[]
  running: boolean
}>) {
  const t = useTranslations()
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  if (steps.length === 0) return null
  const lines = steps.map((step, index) => {
    const now = running && index === steps.length - 1
    return <p key={`${step.domain}-${step.access}-${index}`} className={now ? 'cv-now' : undefined}>{now ? null : <Check aria-hidden="true" size={16} strokeWidth={3} />}{t(chatTraceLabelKey(step.domain, step.access))}</p>
  })
  if (running) return <div data-thinking-trace="running" className="cv-doing" aria-live="off">{lines}</div>
  return <div data-thinking-trace="completed" className="cv-doing">
    <button type="button" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(!expanded)}>{t('chat.trace.steps', { count: steps.length })}</button>
    <div id={panelId} hidden={!expanded} className="cv-doing" aria-live="off">{lines}</div>
  </div>
}

type ChatController = Omit<
  ReturnType<typeof useChatComposer>,
  'fileInputRef' | 'textFileInputRef' | 'handleFileSelect' | 'handleTextFileSelect'
>

function TurnAnnouncement({ content, complete, messageId, claimAnnouncement }: Readonly<{
  content: string
  complete: boolean
  messageId: string
  claimAnnouncement: (messageId: string) => boolean
}>) {
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    if (!complete || !content) return
    let mounted = true
    void Promise.resolve().then(() => {
      if (!mounted || !claimAnnouncement(messageId)) return
      setAnnouncement(stripChatDirectives(content))
    })
    return () => { mounted = false }
  }, [complete, content, messageId, claimAnnouncement])
  return <span data-testid="ai-turn-announcement" aria-live="polite" className="sr-only">{announcement}</span>
}

function moveBetweenTurns(event: KeyboardEvent, feed: HTMLDivElement | null) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key !== 'PageDown' && event.key !== 'PageUp') return
  const target = event.target
  if (!(target instanceof Element)) return
  const article = target.closest('article')
  if (!article || !feed?.contains(article)) return
  const next = event.key === 'PageDown' ? article.nextElementSibling : article.previousElementSibling
  if (next instanceof HTMLElement && next.tagName === 'ARTICLE') {
    event.preventDefault()
    next.focus()
  }
}

function PendingPromptIdea({ hasDraft, disabledReason, onSelect }: Readonly<{
  hasDraft: boolean
  disabledReason: string | undefined
  onSelect: (id: string, label: string, prompt: string) => void
}>) {
  const t = useTranslations()
  const pendingIdea = useChatStore(state => state.contextualSuggestion)
  if (!pendingIdea?.id.startsWith('prompt-library:')) return null
  return <div data-pending-prompt="" className="w-full">
    {hasDraft ? <p role="status" className="text-sm text-[var(--fg-3)]">{t('chat.templates.draftKept')}</p> : null}
    <ListRow accessibilityLabel={findPromptSlot(pendingIdea.prompt) ? undefined : pendingIdea.label} icon={findPromptSlot(pendingIdea.prompt) ? undefined : <OrbitMascot size={24} />} placement="column" title={pendingIdea.label} textMode="label" chevron={false} disabled={hasDraft || !!disabledReason} onClick={() => onSelect(pendingIdea.id.replace('prompt-library:', ''), pendingIdea.label, pendingIdea.prompt)} />
  </div>
}

function ConversationHistoryFeedback({ failed, busy, onRetry }: Readonly<{ failed: boolean; busy: boolean; onRetry: () => void }>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  return <>
    {failed && isOnline ? <div className="cv-failed"><ErrorState message={t('chat.historyError')} action={<RetryWay label={t('common.retry')} onRetry={onRetry} />} /></div> : null}
    <span role="status" aria-live="polite" className="sr-only">{busy ? t('common.loading') : ''}</span>
  </>
}

function twoLines(text: string) {
  if (text.includes('|')) return text
  const words = text.split(' ')
  if (words.length < 3) return text
  let best = 1
  let gap = Infinity
  for (let cut = 1; cut < words.length; cut++) {
    const left = words.slice(0, cut).join(' ').length
    const right = words.slice(cut).join(' ').length
    if (Math.abs(left - right) < gap) { gap = Math.abs(left - right); best = cut }
  }
  return `${words.slice(0, best).join(' ')}|${words.slice(best).join(' ')}`
}

function ConversationTools({ browseRef, onBrowse, onHistory, onDelete, isSending, operationBusy }: Readonly<{ browseRef: React.RefObject<HTMLButtonElement | null>; onBrowse: () => void; onHistory?: () => void; onDelete: () => void; isSending: boolean; operationBusy: boolean }>) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const serverId = useChatStore(state => state.serverConversationId)
  const busy = useChatStore(state => state.conversationBusy || state.queuedPrompts.length > 0)
  const items = [
    ...(onHistory ? [{ id: 'history', label: t('chat.conversation.history'), icon: 'message-circle' }] : []),
    { id: 'browse', label: t('chat.templates.browse'), icon: 'lightbulb' },
    ...(serverId ? [{ id: 'delete', label: t('chat.conversation.delete'), icon: 'trash-2', destructive: true, disabled: busy || isSending || operationBusy }] : []),
  ]
  return <Menu.Root open={open} onOpenChange={setOpen}>
    <Menu.Trigger asChild><button ref={browseRef} type="button" className="k-ib" aria-label={t('common.options')} aria-haspopup="menu" aria-expanded={open}><MoreVertical size={20} strokeWidth={2} aria-hidden="true" /></button></Menu.Trigger>
    <Menu.Content title={t('common.options')} items={items} restoreFocusOnSelect={false} onSelect={(id) => { if (id === 'delete') onDelete(); if (id === 'browse') onBrowse(); if (id === 'history') onHistory?.() }} />
  </Menu.Root>
}

function VoiceView({ composerProps, onStop }: Readonly<{ composerProps: ChatController['composerProps']; onStop: () => void }>) {
  const t = useTranslations()
  if (composerProps.state !== 'recording' && composerProps.state !== 'transcribing') return null
  const transcribing = composerProps.state === 'transcribing'
  const title = transcribing ? composerProps.voiceWords.transcribing : composerProps.voiceWords.recording
  const stop = t('shell.composer.voice.stop')
  return <section data-conversation-voice="" className="cv-ask" aria-label={composerProps.words.inputLabel ?? composerProps.words.placeholder}>
    <BigTitle level={2}>{twoLines(title)}</BigTitle>
    <div className="flex h-16 items-center gap-3"><VoiceWaveform />{transcribing ? null : <RecordingTimer />}</div>
    {composerProps.words.offlineReason ? <p role="status" className="cv-sub">{composerProps.words.offlineReason}</p> : null}
    <div className="cv-ways"><PillButton disabled={transcribing} onClick={onStop}>{stop}</PillButton></div>
  </section>
}

type RestReason = ReturnType<typeof conversationRestReason>

const SHORT_WINDOW = '(max-height: 720px)'
function subscribeShortWindow(notify: () => void) {
  const query = window.matchMedia(SHORT_WINDOW)
  query.addEventListener('change', notify)
  return () => query.removeEventListener('change', notify)
}
function useShortWindow() {
  return useSyncExternalStore(subscribeShortWindow, () => window.matchMedia(SHORT_WINDOW).matches, () => false)
}

function sceneFor(working: boolean, rest: RestReason, empty: boolean, recording: boolean, perched: boolean, short: boolean, lowWindow: boolean): SceneSpec {
  if (recording) return { act: 'hello', options: { target: 'sky', size: 1.9, fy: 0.88 } }
  if (working) return { act: 'busy', options: { target: 'sky', fy: 0.72, size: lowWindow ? 0.95 : 1.5 } }
  if (rest === 'conversation.restLimit') return { act: 'nap', options: { target: 'sky', size: 1.5 } }
  if (rest === 'todayAi.guided.offline') return { act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }
  if (perched && !empty) return { act: 'perch', options: { target: 'desk', x: 0.9, size: 1 } }
  return { act: 'hello', options: { target: 'sky', size: empty ? 2 : short ? 1.6 : 1.2, fy: 0.76 } }
}

function ConversationStart({ rest, limit, pro, onClose }: Readonly<{ rest: RestReason; limit: { title: string; line: string }; pro: boolean; onClose: () => void }>) {
  const t = useTranslations()
  const limited = rest === 'conversation.restLimit'
  const title = limited ? limit.title : rest ? t('chat.offline.title') : t('shell.composer.placeholder')
  const seePro = t('profile.allowance.seePro')
  const today = t('chat.daySummary.open')
  const ways = limited ? <>
    {pro ? null : <Link href="/upgrade" className="k-btn" onClick={onClose}>{seePro}</Link>}
    <Link href="/" className="k-quiet" onClick={onClose}>{today}</Link>
  </> : undefined
  return <ChatEmptyState title={twoLines(title)} line={limited ? limit.line : rest ? t('shell.composer.offline.reason') : undefined} ways={ways} />
}

type TurnActions = Pick<ChatController, 'streamingMessageId' | 'isTyping' | 'isOnline' | 'sendMessage' | 'handleBreakdownConfirmed' | 'revisePendingOperationForBubble' | 'refreshPendingOperationForBubble' | 'confirmAndExecutePendingOperation' | 'prepareStepUpForBubble' | 'verifyStepUpForBubble' | 'canShowFollowUps'> & { blockAnswerInteraction: BlockAnswerInteraction | undefined }

const ConversationTurn = memo(function ConversationTurn({ msg, index, count, context, last, streamingMessageId, isTyping, isOnline, blockAnswerInteraction, sendMessage, handleBreakdownConfirmed, revisePendingOperationForBubble, refreshPendingOperationForBubble, confirmAndExecutePendingOperation, prepareStepUpForBubble, verifyStepUpForBubble, canShowFollowUps, senderIdPrefix, claimAnnouncement, initialMessageIds, initialStreamingMessageId, onActionChipClick, top, measure }: Readonly<TurnActions & {
  msg: ChatMessage
  index: number
  count: number
  context: MessageContext
  last: boolean
  senderIdPrefix: string
  claimAnnouncement: (messageId: string) => boolean
  initialMessageIds: ReadonlySet<string>
  initialStreamingMessageId: string | null
  onActionChipClick: (entityId: string, actionType: string) => void
  top?: number
  measure?: (element: HTMLElement | null) => void
}>) {
  const t = useTranslations()
  const ai = msg.role === 'ai'
  return <article ref={measure} data-index={measure ? index : undefined} style={measure ? { position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${top}px)` } : undefined}
    tabIndex={-1} data-id={msg.id} data-initial={initialMessageIds.has(msg.id) || msg.restored || undefined} aria-labelledby={`${senderIdPrefix}-${msg.id}`} aria-posinset={index + 1} aria-setsize={count} className="cv-turn">
    {ai ? <TurnAnnouncement messageId={msg.id} claimAnnouncement={claimAnnouncement} content={getChatCompletionText(msg, { ready: t('chat.replyReady'), unreadable: t('chat.unreadableReply') })} complete={!msg.restored && (!initialMessageIds.has(msg.id) || msg.id === initialStreamingMessageId) && msg.id !== streamingMessageId && !isTyping} /> : null}
    {ai && msg.plan ? <PlanBlock plan={msg.plan} /> : null}
    <MessageBubble senderLabelId={`${senderIdPrefix}-${msg.id}`} message={msg} context={context}
      blockAnswerInteraction={blockAnswerInteraction} onSendMessage={sendMessage} animateEntry={!msg.restored && !initialMessageIds.has(msg.id)} isStreaming={msg.id === streamingMessageId}
      onBreakdownConfirmed={handleBreakdownConfirmed} onActionChipClick={onActionChipClick} onPendingOperationRevise={revisePendingOperationForBubble} onPendingOperationRefresh={refreshPendingOperationForBubble}
      onPendingOperationConfirmExecute={confirmAndExecutePendingOperation} onPendingOperationPrepareStepUp={prepareStepUpForBubble} onPendingOperationVerifyStepUp={verifyStepUpForBubble} />
    {ai && msg.toolSteps?.length ? <ThinkingTrace steps={unplannedToolSteps(msg.plan, msg.toolSteps)} running={false} /> : null}
    {msg.proactiveItem ? <ProactiveAction isOnline={isOnline} item={msg.proactiveItem} acted={msg.proactiveActed ?? false} onSend={sendMessage} /> : null}
    {ai && last && canShowFollowUps ? <FollowUpChips followUps={msg.followUps ?? []} followUpContext={msg.followUpContext} onSelect={(text) => void sendMessage(text, 'followUp')} /> : null}
  </article>
})

type TurnShared = Omit<React.ComponentProps<typeof ConversationTurn>, 'msg' | 'index' | 'context' | 'last' | 'top' | 'measure'>

const WINDOW_AFTER = 60
const TURN_ESTIMATE = 160
const TURNS_IN_PIECE = 4

function useWaitingTurns(count: number): number {
  const [waiting, setWaiting] = useState(count)
  const [known, setKnown] = useState(count)
  if (known !== count) {
    setKnown(count)
    if (known === 0 && count <= WINDOW_AFTER) setWaiting(Math.max(0, count - TURNS_IN_PIECE))
  }
  useEffect(() => {
    if (waiting > 0) startTransition(() => setWaiting(count > WINDOW_AFTER ? 0 : Math.max(0, waiting - TURNS_IN_PIECE)))
  }, [count, waiting])
  return waiting
}

function showThreadEnd(feed: HTMLDivElement, threadScroll: ChatController['threadScroll']) {
  feed.scrollTo({ top: feed.scrollHeight, behavior: 'auto' })
  threadScroll.recordScroll(feed.scrollTop, feed.scrollHeight - feed.clientHeight)
}

function ConversationTurns({ messages, contexts, feedRef, threadScroll, shared }: Readonly<{ messages: readonly ChatMessage[]; contexts: readonly MessageContext[]; feedRef: { current: HTMLDivElement | null }; threadScroll: ChatController['threadScroll']; shared: TurnShared }>) {
  const heights = useRef(new Map<string, number>())
  const waiting = useWaitingTurns(messages.length)
  useLayoutEffect(() => {
    if (feedRef.current?.querySelector('article') && threadScroll.isFollowing()) showThreadEnd(feedRef.current, threadScroll)
  }, [feedRef, threadScroll, waiting])
  useLayoutEffect(() => {
    if (messages.length > WINDOW_AFTER) return
    for (const turn of feedRef.current?.querySelectorAll<HTMLElement>('article[data-id]') ?? []) heights.current.set(turn.dataset.id!, turn.offsetHeight)
  }, [feedRef, messages, waiting])
  if (messages.length > WINDOW_AFTER && waiting > 0) return null
  if (messages.length > WINDOW_AFTER) return <WindowedTurns messages={messages} contexts={contexts} feedRef={feedRef} heights={heights} shared={shared} />
  return messages.slice(waiting).map((msg, place) => {
    const index = waiting + place
    return <ConversationTurn key={msg.id} {...shared} msg={msg} index={index} context={contexts[index]!} last={index === messages.length - 1} />
  })
}

/**
 * The turns of a long conversation: only the turns near the screen, the focused turn and the last turn are mounted, so a keystroke, a scroll or a streaming answer never costs more in a longer conversation.
 * WHY: not `VirtualRows`: the thread scrolls in its own feed, follows its end, grows at the end while an answer streams and keeps the last turn mounted for the screen reader, so each turn stands at its own place.
 * https://tanstack.com/virtual/latest/docs/api/virtualizer
 */
function WindowedTurns({ messages, contexts, feedRef, heights, shared }: Readonly<{
  messages: readonly ChatMessage[]
  contexts: readonly MessageContext[]
  feedRef: { current: HTMLDivElement | null }
  heights: { current: Map<string, number> }
  shared: TurnShared
}>) {
  'use no memo'
  const windowRef = useRef<HTMLDivElement>(null)
  const [margin, setMargin] = useState(0)
  const [gap, setGap] = useState(0)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const focusedIndex = focusedId === null ? -1 : messages.findIndex(message => message.id === focusedId)
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLElement>({
    count: messages.length,
    getScrollElement: () => feedRef.current,
    estimateSize: (index) => heights.current.get(messages[index]!.id) ?? TURN_ESTIMATE,
    getItemKey: (index) => messages[index]!.id,
    gap,
    scrollMargin: margin,
    overscan: 6,
    rangeExtractor: (range) => [...new Set([...defaultRangeExtractor(range), range.count - 1, ...(focusedIndex >= 0 ? [focusedIndex] : [])])].sort((a, b) => a - b),
  })
  useLayoutEffect(() => {
    const element = windowRef.current
    if (!element) return
    const read = () => {
      setMargin(element.offsetTop)
      setGap(Number.parseFloat(getComputedStyle(element.parentElement!).rowGap) || 0)
    }
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  const last = messages.length - 1
  return <div ref={windowRef} data-turn-window="" style={{ position: 'relative', height: virtualizer.getTotalSize() }}
    role="presentation" onFocus={(event) => setFocusedId(event.target.closest<HTMLElement>('article')?.dataset.id ?? null)} onBlur={() => setFocusedId(null)}>
    {virtualizer.getVirtualItems().map((item) => <ConversationTurn key={item.key} {...shared} msg={messages[item.index]!} index={item.index} context={contexts[item.index]!} last={item.index === last}
      top={item.start - margin} measure={virtualizer.measureElement} />)}
  </div>
}

function ConversationStage({ recording, loading, start, rest, limit, pro, composerProps, onStop, onClose }: Readonly<{ recording: boolean; loading: boolean; start: boolean; rest: RestReason; limit: { title: string; line: string }; pro: boolean; composerProps: ChatController['composerProps']; onStop: () => void; onClose: () => void }>) {
  const t = useTranslations()
  if (recording) return <VoiceView composerProps={composerProps} onStop={onStop} />
  if (loading) return <div className="cv-ask"><PageSkeleton shape="talk" label={t('common.loading')} top={null} /></div>
  return start ? <ConversationStart rest={rest} limit={limit} pro={pro} onClose={onClose} /> : null
}

function ConversationDesk({ notice, composerProps, disabledReason, messageCount, awaitingAnswer, inputSelection, setInputSelection, onSelectIdea }: Readonly<{
  notice: ReactNode
  composerProps: ChatController['composerProps']
  disabledReason: string | undefined
  messageCount: number
  awaitingAnswer: boolean
  inputSelection: { start: number; end: number } | undefined
  setInputSelection: (selection: { start: number; end: number } | undefined) => void
  onSelectIdea: (id: string, label: string, prompt: string) => void
}>) {
  const [keepsKeyboardClosed] = useState(() => useUIStore.getState().aiConversationOpenedToRead && window.matchMedia('(pointer: coarse)').matches)
  return <section data-paper="flip" data-scene="desk" className="k-desk cv-desk" data-conversation-desk="">
    <div className="cv-desk-in">
      {notice !== undefined ? <div data-shell-notice="">{notice}</div> : null}
      <PendingPromptIdea hasDraft={!!composerProps.value} disabledReason={disabledReason} onSelect={onSelectIdea} />
      <Composer {...(composerProps.state === 'offline' && messageCount === 0 ? { ...composerProps, limitReason: '' } : composerProps)} suggestions={(messageCount === 0 && composerProps.value) || awaitingAnswer ? [] : composerProps.suggestions} inputSelection={inputSelection} onChangeValue={value => { setInputSelection(undefined); composerProps.onChangeValue(value) }} autoFocus keepsKeyboardClosed={keepsKeyboardClosed} suggestionLayout={messageCount === 0 ? 'list' : 'line'} />
    </div>
  </section>
}

function selectPromptIdea(
  io: {
    disabledReason: string | null | undefined
    sendMessage: (text: string) => unknown
    setLibraryOpen: (open: boolean) => void
    setInputSelection: (selection: { start: number; end: number }) => void
    returnToConversation: () => void
  },
  idea: { id: string; label: string; prompt: string },
) {
  if (io.disabledReason) return
  if (!findPromptSlot(idea.prompt)) {
    void io.sendMessage(idea.prompt)
    io.returnToConversation()
    return
  }
  const selection = preparePromptTemplate(useChatStore.getState(), idea)
  io.setLibraryOpen(false)
  if (!selection) { io.returnToConversation(); return }
  useChatStore.getState().setContextualSuggestion(null)
  io.setInputSelection(selection)
}

function PendingTurn({ show, steps, visible }: Readonly<{ show: boolean; steps: ReturnType<typeof unplannedToolSteps>; visible: boolean }>) {
  const t = useTranslations()
  if (!show && steps.length === 0) return null
  return <ConversationReveal animate className="cv-turn">
    {show ? <div data-ai-pending aria-hidden="true" className="cv-doing" style={{ animationPlayState: visible ? 'running' : 'paused' }}><p className="cv-now">{t('chat.trace.unknown')}</p></div> : <ThinkingTrace steps={steps} running />}
  </ConversationReveal>
}

function ConversationBottom({ recording, limited, libraryOpen, scene, goalId, onCloseGoal, desk }: Readonly<{ recording: boolean; limited: boolean; libraryOpen: boolean; scene: SceneSpec; goalId: string | null; onCloseGoal: () => void; desk: ReactNode }>) {
  const t = useTranslations()
  let bottom: ReactNode = desk
  if (recording || limited) bottom = null
  return <>
    {bottom}
    {libraryOpen ? null : <SceneSlot scene={scene} />}
    {goalId ? <GoalPageOverlay label={t('nav.progress')} backLabel={t('common.back')} onClose={onCloseGoal} goalId={goalId} /> : null}
  </>
}

function LibraryLayer({ open, PromptLibrary, failed, onBack, onRetry, onSelect, chat, disabledReason }: Readonly<{
  open: boolean
  PromptLibrary: typeof import('./prompt-library').PromptLibrary | undefined
  failed: boolean
  onBack: () => void
  onRetry: () => void
  onSelect: (id: string, label: string, prompt: string) => void
  chat: ChatController
  disabledReason: string | undefined
}>) {
  return <>
    {open && PromptLibrary ? <PromptLibrary key="prompt-library" onBack={onBack} onSelect={onSelect} suggestions={chat.composerProps.suggestions} hasProAccess={chat.hasProAccess} hasGoogleConnection={chat.hasGoogleConnection} disabledReason={disabledReason} mascotState={conversationMascotState(chat)} /> : null}
    {open && !PromptLibrary && failed ? <PromptLibraryLoadFailure onBack={onBack} onRetry={onRetry} /> : null}
  </>
}

function useLibraryModule(open: boolean) {
  const [module, setModule] = useState<typeof import('./prompt-library') | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!open || module) return
    let active = true
    void import('@/components/chat/prompt-library').then(
      loaded => { if (active) setModule(loaded) },
      () => { if (active) setFailed(true) },
    )
    return () => { active = false }
  }, [open, module, attempt])
  return { module, failed, retry: () => setAttempt(count => count + 1) }
}

function useConversationKeys(feedRef: { current: HTMLDivElement | null }, libraryOpen: boolean, returnToConversation: () => void, close: () => void) {
  useEffect(() => {
    function handleKeydown(event: KeyboardEvent) {
      moveBetweenTurns(event, feedRef.current)
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (libraryOpen) { event.preventDefault(); returnToConversation(); return }
      if (event.isComposing || isWritingInOtherField(event.target)) return
      close()
    }
    document.addEventListener('keydown', handleKeydown)
    return () => document.removeEventListener('keydown', handleKeydown)
  }, [feedRef, close, libraryOpen, returnToConversation])
}

function useDeferredFlag(value: boolean) {
  const [flag, setFlag] = useState(false)
  useEffect(() => {
    let mounted = true
    void Promise.resolve().then(() => { if (mounted) setFlag(value) })
    return () => { mounted = false }
  }, [value])
  return flag
}

function isWritingInOtherField(target: EventTarget | null) {
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) return !target.hasAttribute('data-composer-input') && target.value.trim().length > 0
  return target instanceof HTMLElement && target.isContentEditable && Boolean(target.textContent.trim())
}

function useFollowResize(
  feedRef: { current: HTMLDivElement | null },
  contentRef: { current: HTMLDivElement | null },
  threadScroll: ChatController['threadScroll'],
  scrollToBottom: () => void,
) {
  useEffect(() => {
    const feed = feedRef.current
    const content = contentRef.current
    if (!feed || !content) return
    const observer = new ResizeObserver(() => { followThread(feed, threadScroll, scrollToBottom) })
    observer.observe(feed)
    observer.observe(content)
    return () => observer.disconnect()
  }, [feedRef, contentRef, scrollToBottom, threadScroll])
}

function useRegisterChatContainer(
  chatContainerRef: { current: HTMLDivElement | null },
  threadScroll: ChatController['threadScroll'],
) {
  return useCallback((element: HTMLDivElement | null) => {
    chatContainerRef.current = element
    if (!element || useChatStore.getState().proactiveEntryId) return
    threadScroll.recordScroll(element.scrollTop, element.scrollHeight - element.clientHeight)
    threadScroll.followLatest(element.scrollTop)
    if (!element.querySelector('article')) return
    showThreadEnd(element, threadScroll)
  }, [chatContainerRef, threadScroll])
}

function usePeek(limited: boolean, keepsThread: () => boolean) {
  const [peek, setPeek] = useState(false)
  const [wasLimited, setWasLimited] = useState(limited)
  if (limited !== wasLimited) {
    setWasLimited(limited)
    setPeek(limited && keepsThread())
  }
  return [peek, setPeek] as const
}

/** The press that opens the conversation draws its frame and its field, and the turns follow in short pieces, the newest first. */
// eslint-disable-next-line sonarjs/cognitive-complexity -- WHY: chat state and its refs stay in the same mounted component across admission and composer changes. https://react.dev/learn/preserving-and-resetting-state
export function AiConversation({ chat, notice }: Readonly<{ chat: ChatController; notice?: ReactNode }>) {
  const t = useTranslations()
  const history = useConversationHistory()
  const historyBusy = useChatStore(state => state.conversationBusy)
  const beforeOrder = useChatStore(state => state.conversationBeforeOrder)
  const navigate = useChatNavigation()
  const setAiConversationOpen = useUIStore((state) => state.setAiConversationOpen)
  const close = useCallback(() => setAiConversationOpen(false), [setAiConversationOpen])
  const {
    chatContainerRef,
    threadScroll,
    scrollToBottom,
    trackCardOperation: trackOperation,
    messages,
    isTyping,
    streamingMessageId,
    showSuggestions,
    sendMessage,
    activeSteps,
    isPendingOperationBusy = false,
    composerProps,
  } = chat
  const prependPosition = useRef<{ height: number; offset: number; firstId: string | undefined } | null>(null)
  useLayoutEffect(() => {
    const feed = chatContainerRef.current
    const position = prependPosition.current
    if (!feed || !position) return
    if (messages[0]?.id === position.firstId) {
      prependPosition.current = { height: feed.scrollHeight, offset: feed.scrollTop, firstId: position.firstId }
      return
    }
    feed.scrollTop = position.offset + feed.scrollHeight - position.height
    prependPosition.current = null
  }, [chatContainerRef, messages])
  const proactiveEntryId = useChatStore((state) => state.proactiveEntryId)
  const threadContentRef = useRef<HTMLDivElement>(null)
  const registerChatContainer = useRegisterChatContainer(chatContainerRef, threadScroll)

  useEffect(() => {
    const feed = chatContainerRef.current
    if (!proactiveEntryId || !feed) return
    threadScroll.stopFollowing()
    feed.scrollTo({ top: 0, behavior: 'auto' })
    useChatStore.getState().clearProactiveEntry(proactiveEntryId)
  }, [chatContainerRef, proactiveEntryId, threadScroll])

  useFollowResize(chatContainerRef, threadContentRef, threadScroll, scrollToBottom)

  const trackCardOperation: ChatController['trackCardOperation'] = useCallback((operation) => {
    threadScroll.followLatest(chatContainerRef.current?.scrollTop)
    return trackOperation(operation)
  }, [chatContainerRef, trackOperation, threadScroll])

  const [pendingVisible, setPendingVisible] = useState(true)
  const activePlan = messages.find(message => message.id === streamingMessageId)?.plan
  const traceSteps = unplannedToolSteps(activePlan, activeSteps)
  const { showPendingReply, replyWorking } = getChatReplyState({ isTyping, streamingMessageId, activeStepCount: activeSteps.length, hasPlan: Boolean(activePlan), atMessageLimit: chat.atMessageLimit })
  const announcingWork = useDeferredFlag(replyWorking)

  const onFeedScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const feed = event.currentTarget
    if (feed.scrollTop <= 0 && beforeOrder !== null && !historyBusy && !prependPosition.current) {
      threadScroll.stopFollowing()
      prependPosition.current = { height: feed.scrollHeight, offset: feed.scrollTop, firstId: messages[0]?.id }
      void history.loadEarlier().then(changed => { if (!changed) prependPosition.current = null })
    }
    threadScroll.recordScroll(feed.scrollTop, feed.scrollHeight - feed.clientHeight)
    setPendingVisible(feed.scrollHeight - feed.clientHeight - feed.scrollTop < 40)
  }

  const senderIdPrefix = useId()
  const announcedMessageIds = useRef(new Set<string>())
  const claimAnnouncement = useCallback((messageId: string) => {
    if (announcedMessageIds.current.has(messageId)) return false
    announcedMessageIds.current.add(messageId)
    return true
  }, [])

  const [initialMessageIds] = useAccountScopedState(() => new Set(messages.map((message) => message.id)))
  const [initialStreamingMessageId] = useAccountScopedState(() => streamingMessageId)

  const [selectedGoalId, setSelectedGoalId] = useAccountScopedState<string | null>(null)

  const [libraryOpen, setLibraryOpen] = useAccountScopedState(false)
  const { module: libraryModule, failed: libraryLoadFailed, retry: retryLibrary } = useLibraryModule(libraryOpen)
  const PromptLibrary = libraryModule?.PromptLibrary
  const [inputSelection, setInputSelection] = useState<{ start: number; end: number } | undefined>()
  const libraryTrigger = useRef<{ current: HTMLButtonElement | null } | null>(null)
  const returnFocusVersion = useRef(0)
  const browseHeaderRef = useRef<HTMLButtonElement>(null)
  const disabledReason = promptDisabledReason(chat, t)
  const openLibrary = (trigger: { current: HTMLButtonElement | null }) => { returnFocusVersion.current++; libraryTrigger.current = trigger; setLibraryOpen(true) }
  const returnToConversation = useCallback(() => {
    setLibraryOpen(false)
    const version = ++returnFocusVersion.current
    requestAnimationFrame(() => { if (version === returnFocusVersion.current) (libraryTrigger.current?.current ?? browseHeaderRef.current)?.focus() })
  }, [setLibraryOpen])
  const selectIdea = (id: string, label: string, prompt: string) => selectPromptIdea({ disabledReason, sendMessage, setLibraryOpen, setInputSelection, returnToConversation }, { id, label, prompt })

  const handleActionChipClick = useCallback((entityId: string, actionType: string) => {
    if (CHAT_GOAL_ACTION_TYPES.has(actionType)) {
      setSelectedGoalId(entityId)
      return
    }

    setSelectedGoalId(null)
    navigate(`/habits/${entityId}`)
  }, [navigate, setSelectedGoalId])

  useConversationKeys(chatContainerRef, libraryOpen, returnToConversation, close)

  const [readContexts] = useState(createMessageContexts)
  const messageContexts = useMemo(() => readContexts(messages), [readContexts, messages])
  const turnActions = useTurnActions(chat)
  const turnShared: TurnShared = {
    count: messages.length, streamingMessageId, isTyping, isOnline: chat.isOnline, canShowFollowUps: chat.canShowFollowUps, blockAnswerInteraction: turnActions.blockAnswerInteraction, sendMessage: turnActions.sendMessage,
    handleBreakdownConfirmed: turnActions.handleBreakdownConfirmed, revisePendingOperationForBubble: chat.revisePendingOperationForBubble, refreshPendingOperationForBubble: chat.refreshPendingOperationForBubble,
    confirmAndExecutePendingOperation: chat.confirmAndExecutePendingOperation, prepareStepUpForBubble: chat.prepareStepUpForBubble, verifyStepUpForBubble: chat.verifyStepUpForBubble,
    senderIdPrefix, claimAnnouncement, initialMessageIds, initialStreamingMessageId, onActionChipClick: handleActionChipClick,
  }
  const [asking, setAsking] = useState(false)
  const wideWindow = useIsWideDesktop()
  const lowWindow = useShortWindow()
  const recording = composerProps.state === 'recording' || composerProps.state === 'transcribing'
  const rest = conversationRestReason(chat)
  const limited = rest === 'conversation.restLimit'
  const [peek, setPeek] = usePeek(limited, () => keepsThreadAtLimit(chat, messages, { ids: initialMessageIds, streamingId: initialStreamingMessageId }))
  const moment = limited && !peek
  const atStart = showSuggestions || (limited && messages.length === 0)
  const scene = sceneFor(replyWorking || showPendingReply, rest, atStart, recording, wideWindow && !asking, asking || messages.length <= 2, lowWindow)
  const stopVoice = () => buildComposerPrimaryControl(composerProps).onSelect()

  return (
    <AskOpenContext.Provider value={setAsking}>
    <ChatCardOperationContext.Provider value={trackCardOperation}>
    <div className="cv" data-screen="chat" data-paper={recording ? 'moment' : undefined}>
      <div className="cv-talk isolate flex min-h-0 flex-1 flex-col" inert={libraryOpen} aria-hidden={libraryOpen}>
      <div data-conversation-header="" className="cv-top relative z-6">
        <TopBar onBack={peek ? () => setPeek(false) : close} backLabel={t('common.closeConversation')} tools={<ConversationTools browseRef={browseHeaderRef} onBrowse={() => openLibrary(browseHeaderRef)} onHistory={limited && !peek && messages.length > 0 ? () => setPeek(true) : undefined} onDelete={history.requestDelete} isSending={chat.isSending} operationBusy={isPendingOperationBusy} />} />
      </div>
        <ConversationHistoryFeedback failed={history.failed !== null} busy={historyBusy} onRetry={history.retry} />
      <span role="status" aria-live="polite" className="sr-only">{announcingWork ? t('chat.trace.working') : ''}</span>

      <PlanAnnouncements messages={messages} />
      <div data-scene="sky" className="cv-sky" />
      <ConversationStage recording={recording} loading={historyBusy && messages.length === 0} start={(atStart || moment) && !historyBusy && !asking} rest={rest} limit={{ title: chat.limitTitle, line: chat.limitLine }} pro={chat.hasProAccess} composerProps={composerProps} onStop={stopVoice} onClose={close} />
      <div
        ref={registerChatContainer}
        data-testid="conversation-thread"
        data-filled={!showSuggestions}
        onScroll={onFeedScroll}
        className="cv-feed relative z-6"
        hidden={recording || moment}
        role={messages.length > 0 ? 'feed' : undefined}
        aria-busy={replyWorking || isPendingOperationBusy}
        aria-label={messages.length > 0 ? t('chat.title') : undefined}
      >
        <div ref={threadContentRef} className="cv-thread">
        <ConversationTurns messages={messages} contexts={messageContexts} feedRef={chatContainerRef} threadScroll={threadScroll} shared={turnShared} />
        <PendingTurn show={showPendingReply} steps={traceSteps} visible={pendingVisible} />
        </div>
        {messages.length > 0 ? <p data-testid="ai-ai-disclosure" className="cv-disclosure">{t('aiDisclosure.notMedicalAdvice')}</p> : null}
      </div>

      <div data-ask-slot="" className="cv-ask-slot" />

      <ConversationBottom recording={recording} limited={limited} libraryOpen={libraryOpen} scene={scene} goalId={selectedGoalId} onCloseGoal={() => setSelectedGoalId(null)}
        desk={<ConversationDesk notice={notice} composerProps={composerProps} disabledReason={disabledReason} messageCount={messages.length} awaitingAnswer={messageAwaitsAnswer(messages.at(-1))} inputSelection={inputSelection} setInputSelection={setInputSelection} onSelectIdea={selectIdea} />} />
      </div>
      <LibraryLayer open={libraryOpen} PromptLibrary={PromptLibrary} failed={libraryLoadFailed} onBack={returnToConversation} onRetry={retryLibrary} onSelect={selectIdea} chat={chat} disabledReason={disabledReason} />
      <ConfirmSheet open={history.confirmationOpen} title={t('chat.conversation.deleteTitle')} message={t('chat.conversation.deleteBody')} confirmLabel={t('chat.conversation.delete')} destructive onCancel={history.cancelDelete} onConfirm={() => { void history.confirmDelete() }} />
    </div>
    </ChatCardOperationContext.Provider>
    </AskOpenContext.Provider>
  )
}
