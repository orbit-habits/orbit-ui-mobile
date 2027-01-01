import { PlanBlock, PlanAnnouncements } from './plan-block'
import { PendingActionRows, usePendingActionScroll } from './pending-action-scroll'
import { useConversationHistory } from '@/hooks/use-conversation-history'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { useOffline } from '@/hooks/use-offline'
import { ErrorState } from '@/components/ui/error-state'
import { ConversationReveal } from './conversation-motion'
import { ShellContent } from '@/components/shell/shell-content';
import { useShellContentStyle } from '@/components/shell/shell-side-insets';
import { ProactiveAction } from './proactive-action'
import { ChatCardOperationContext } from '@/hooks/use-chat-card-operation'
import { RetryWay } from '@/components/kit/ways'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { useScreen } from '@/components/kit/use-screen'
import { memo, useState, useRef, useCallback, useEffect, useMemo, useId } from "react";
import { useOverlayBack } from "@/hooks/use-overlay-back";
import {
  View,
  Text,
  Keyboard,
  AccessibilityInfo,
  Pressable,
  Platform,
  type ListRenderItem,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  useWindowDimensions,
} from "react-native";
import { useChatNavigation } from "@/hooks/use-chat-navigation";
import { useTurnActions } from "@/hooks/use-turn-actions";
import { useTranslation } from "react-i18next";
import type { ChatMessage } from "@orbit/shared/types";
import { CHAT_GOAL_ACTION_TYPES } from "@orbit/shared/hooks";
import { unplannedToolSteps, getChatCompletionText, chatTraceLabelKey, stripChatDirectives, findPromptSlot, preparePromptTemplate, promptDisabledReason, keepsThreadAtLimit, conversationMascotState, conversationRestReason, getChatReplyState, messageAwaitsAnswer, createMessageContexts, type BlockAnswerInteraction, type MessageContext } from "@orbit/shared/chat";
import type { useChatComposer } from "@/hooks/use-chat-composer";
import { MessageBubble } from "@/components/message-bubble";
import { KeyboardAwareFlatList, KeyboardAwareSheetScrollView, KeyboardAwareView } from '@/components/ui/keyboard-aware-scroll-view';
import { Composer } from "@/components/shell/composer";
import { ChatEmptyState } from "@/components/chat/chat-empty-state";
import { AskSlot, useAskHost } from './ask-stage'
import { PendingReply, type PendingReplyHandle } from "@/components/chat/pending-reply";
import { FollowUpChips } from "@/components/chat/follow-up-chips";
import { GoalPageOverlay } from "@/components/goals/goal-page-overlay";
import { TopBar } from '@/components/kit/top-bar';
import { Desk } from '@/components/kit/desk';
import { SceneSlot, useSceneAnchor } from '@/components/kit/scene-slot';
import { usePaperTokens } from '@/components/kit/paper';
import { Link } from 'expo-router';
import type { SceneSpec } from '@orbit/shared/contracts/kit';
import { OrbitMascot } from "@/components/ui/orbit-mascot";
import { Check, ChevronDown, MoreVertical } from "@/components/ui/icons";
import * as Menu from "@/components/ui/dropdown-menu";
import { Press } from "@/components/kit/press";
import { useChatStore } from '@/stores/chat-store';
import { ListRow } from '@/components/ui/list-row';
import { PromptLibrary } from '@/components/chat/prompt-library';
import { createStyles } from "@/components/chat/conversation.styles";
import { useKeyboardOpen } from '@/lib/use-keyboard-open';
import { useKeyboardHeight } from '@/lib/use-keyboard-height';
import { useConversationKeyboardScroll } from "@/components/chat/use-conversation-keyboard-scroll";
import { createTokensV2 } from "@/lib/theme";
import { useAppTheme } from "@/lib/use-app-theme";
import { useUIStore } from "@/stores/ui-store";

type ChatController = ReturnType<typeof useChatComposer>;

function ThinkingTrace({ steps, running }: Readonly<{
  steps: readonly { domain: string; access: string }[];
  running: boolean;
}>) {
  const { t } = useTranslation();
  const { currentScheme, currentTheme } = useAppTheme();
  const tokens = createTokensV2(currentScheme, currentTheme);
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  if (steps.length === 0) return null;
  const lines = steps.map((step, index) => <View key={`${step.domain}-${step.access}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    {running && index === steps.length - 1 ? null : <Check accessible={false} size={16} strokeWidth={3} color={tokens.fg3} />}
    <Text style={{ color: running && index === steps.length - 1 ? tokens.fg1 : tokens.fg3, fontSize: 15, flexShrink: 1 }}>{t(chatTraceLabelKey(step.domain, step.access))}</Text>
  </View>);
  if (running) return <View testID="thinking-trace-running" accessibilityLiveRegion="none" style={{ gap: 4, paddingVertical: SPACING.s8 }}>{lines}</View>;
  return <View testID="thinking-trace-completed" style={{ paddingVertical: SPACING.s8 }}>
    <Pressable accessibilityRole="button" aria-expanded={expanded} accessibilityLabel={t('chat.trace.steps', { count: steps.length })} onPress={() => setExpanded(!expanded)} style={{ minHeight: TOUCH_TARGET_MIN, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ color: tokens.fg3, fontSize: 14 }}>{t('chat.trace.steps', { count: steps.length })}</Text>
      <ChevronDown size={16} color={tokens.fg3} strokeWidth={1.5} style={expanded ? { transform: [{ rotate: '180deg' }] } : undefined} />
    </Pressable>
    <View nativeID={panelId} accessibilityLiveRegion="none" style={{ display: expanded ? 'flex' : 'none', gap: 4 }}>{lines}</View>
  </View>;
}

function TurnAnnouncement({ content, complete, messageId, claimAnnouncement }: Readonly<{
  content: string;
  complete: boolean;
  messageId: string;
  claimAnnouncement: (messageId: string) => boolean;
}>) {
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (!complete || !content) return;
    let mounted = true;
    void Promise.resolve().then(() => {
      if (!mounted || !claimAnnouncement(messageId)) return;
      setAnnouncement(stripChatDirectives(content));
    });
    return () => { mounted = false; };
  }, [complete, content, messageId, claimAnnouncement]);
  return <Text testID="ai-turn-announcement" accessibilityLiveRegion="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{announcement}</Text>;
}

function PendingPromptIdea({ hasDraft, disabledReason, onSelect }: Readonly<{
  hasDraft: boolean;
  disabledReason: string | undefined;
  onSelect: (id: string, label: string, prompt: string) => void;
}>) {
  const { t } = useTranslation();
  const { currentScheme, currentTheme } = useAppTheme();
  const tokens = createTokensV2(currentScheme, currentTheme);
  const pendingIdea = useChatStore(state => state.contextualSuggestion);
  if (!pendingIdea?.id.startsWith('prompt-library:')) return null;
  return <View style={{ paddingHorizontal: SPACING.s16 }}>
    {hasDraft ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: 'Geist_400Regular', fontSize: 14, color: tokens.fg3 }}>{t('chat.templates.draftKept')}</Text> : null}
    <ListRow accessibilityLabel={findPromptSlot(pendingIdea.prompt) ? undefined : pendingIdea.label} icon={findPromptSlot(pendingIdea.prompt) ? undefined : <OrbitMascot size={24} />} placement="column" title={pendingIdea.label} textMode="label" chevron={false} disabled={hasDraft || !!disabledReason} onClick={() => onSelect(pendingIdea.id.replace('prompt-library:', ''), pendingIdea.label, pendingIdea.prompt)} />
  </View>;
}

function ConversationHistoryFeedback({ failed, busy, onRetry }: Readonly<{ failed: boolean; busy: boolean; onRetry: () => void }>) {
  const { t } = useTranslation()
  const { margin } = useScreen()
  const { isOnline } = useOffline()
  return <>
    {failed && isOnline ? <View testID="conversation-failed" style={{ paddingHorizontal: margin }}><ErrorState message={t('chat.historyError')} action={<RetryWay label={t('common.retry')} onRetry={onRetry} />} /></View> : null}
    <Text accessibilityLiveRegion="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{busy ? t('common.loading') : ''}</Text>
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

type RestReason = ReturnType<typeof conversationRestReason>

const LIBRARY_SCENE: SceneSpec = { act: 'perch', options: { target: 'sheet', x: 0.85, size: 0.62, looks: [['sheet', 0.5, 0.5]] } }

function sceneFor(working: boolean, rest: RestReason, empty: boolean, lowWindow: boolean): SceneSpec {
  if (working) return { act: 'busy', options: { target: 'sky', fy: 0.72, size: lowWindow ? 0.95 : 1.5 } }
  if (rest === 'conversation.restLimit') return { act: 'nap', options: { target: 'sky', size: 1.5 } }
  if (rest === 'todayAi.guided.offline') return { act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }
  return { act: 'hello', options: { target: 'sky', size: empty ? 2 : 1.2, fy: 0.76 } }
}

function ConversationStart({ rest, limit, pro, onClose }: Readonly<{ rest: RestReason; limit: { title: string; line: string }; pro: boolean; onClose: () => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const limited = rest === 'conversation.restLimit'
  const title = limited ? limit.title : rest ? t('chat.offline.title') : t('shell.composer.placeholder')
  const seePro = t('profile.allowance.seePro')
  const today = t('chat.daySummary.open')
  const ways = limited ? <>
    {pro ? null : <Link href="/upgrade" onPress={onClose} style={{ color: tokens.primaryText, fontFamily: 'Geist_500Medium', fontSize: 16, minHeight: 48, lineHeight: 48 }}>{seePro}</Link>}
    <Link href="/" onPress={onClose} style={{ color: tokens.fg2, fontFamily: 'Geist_500Medium', fontSize: 15, minHeight: 48, lineHeight: 48 }}>{today}</Link>
  </> : undefined
  return <ChatEmptyState title={twoLines(title)} line={limited ? limit.line : rest ? t('shell.composer.offline.reason') : undefined} ways={ways} />
}

function ConversationTools({ optionsRef, onBrowse, onHistory, onDelete, isSending, operationBusy }: Readonly<{ optionsRef: React.RefObject<View | null>; onBrowse: () => void; onHistory?: () => void; onDelete: () => void; isSending: boolean; operationBusy: boolean }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const serverId = useChatStore(state => state.serverConversationId)
  const busy = useChatStore(state => state.conversationBusy || state.queuedPrompts.length > 0)
  const items = [
    ...(onHistory ? [{ id: 'history', label: t('chat.conversation.history'), icon: 'message-circle' }] : []),
    { id: 'browse', label: t('chat.templates.browse'), icon: 'lightbulb' },
    ...(serverId ? [{ id: 'delete', label: t('chat.conversation.delete'), icon: 'trash-2', destructive: true, disabled: busy || isSending || operationBusy }] : []),
  ]
  return <Menu.Root>
    <Menu.Trigger asChild>
      <Press ref={optionsRef} collapsable={false} accessibilityRole="button" accessibilityLabel={t('common.options')} pressScale={0.86} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><MoreVertical size={24} strokeWidth={2} color={tokens.fg1} /></Press>
    </Menu.Trigger>
    <Menu.Content title={t('common.options')} items={items} onSelect={(id) => { if (id === 'delete') onDelete(); if (id === 'browse') onBrowse(); if (id === 'history') onHistory?.() }} />
  </Menu.Root>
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

type FeedHandlerDeps = {
  onEdge: (moved: boolean) => void
  beforeOrder: string | number | null
  historyBusy: boolean
  threadScroll: ChatController['threadScroll']
  history: ReturnType<typeof useConversationHistory>
  pendingVisible: { current: boolean }
  pendingReplyRef: { current: PendingReplyHandle | null }
  keyboardScroll: ReturnType<typeof useConversationKeyboardScroll>
  initialScrollPending: { current: boolean }
  flatListRef: ChatController['flatListRef']
}

function conversationLayout({ askOpen, limited, peek, showSuggestions, messageCount }: Readonly<{ askOpen: boolean; limited: boolean; peek: boolean; showSuggestions: boolean; messageCount: number }>) {
  const start = !askOpen && ((limited && (!peek || messageCount === 0)) || (!limited && showSuggestions))
  return { start, feed: !askOpen && !start, desk: !askOpen && !limited }
}

function useFeedHandlers({ onEdge, beforeOrder, historyBusy, threadScroll, history, pendingVisible, pendingReplyRef, keyboardScroll, initialScrollPending, flatListRef }: FeedHandlerDeps) {
  // WHY: the list reports the offset 0 while it opens, before it is at its end. Without this, an account with more history read that as a scroll to the top and stayed there. https://reactnative.dev/docs/scrollview#onscroll
  const leftTop = useRef(false)
  // WHY: the keyboard, a new layout and an animated scroll of the app move the offset up with no touch, and Android reports momentum for the scroll of the app too. Only a touch and its momentum stop the follow, so a turn of another device still comes into view at the end. https://reactnative.dev/docs/scrollview#onmomentumscrollend
  const dragged = useRef(false)
  const actions = usePendingActionScroll(flatListRef)
  return {
    rows: actions.rows,
    onScrollBeginDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => { leftTop.current = true; dragged.current = true; actions.begin(event) },
    onScrollEndDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => { if (!event.nativeEvent.velocity?.y) dragged.current = false },
    onMomentumScrollEnd: (event: NativeSyntheticEvent<NativeScrollEvent>) => { dragged.current = false; actions.settle(event) },
    onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      onEdge(contentOffset.y > 0)
      if (contentOffset.y > 0) leftTop.current = true
      if (contentOffset.y <= 0 && leftTop.current && beforeOrder !== null && !historyBusy) {
        threadScroll.stopFollowing()
        void history.loadEarlier()
      }
      const following = threadScroll.isFollowing();
      threadScroll.recordScroll(contentOffset.y, contentSize.height - layoutMeasurement.height);
      if (following && !dragged.current && !threadScroll.isFollowing()) threadScroll.followLatest(contentOffset.y);
      const visible = contentSize.height - layoutMeasurement.height - contentOffset.y < 40;
      if (pendingVisible.current !== visible) {
        pendingVisible.current = visible;
        pendingReplyRef.current?.setVisible(visible);
      }
    },
    onLayout: () => {
      keyboardScroll.onLayout();
      if (initialScrollPending.current && threadScroll.isFollowing()) flatListRef.current?.scrollToEnd({ animated: false });
    },
  }
}

function ConversationHeader({ optionsRef, peek, onBack, onClose, onBrowse, onHistory, onDelete, isSending, operationBusy }: Readonly<{ optionsRef: React.RefObject<View | null>; peek: boolean; onBack: () => void; onClose: () => void; onBrowse: () => void; onHistory?: () => void; onDelete: () => void; isSending: boolean; operationBusy: boolean }>) {
  const { t } = useTranslation()
  return <TopBar onBack={peek ? onBack : onClose} backLabel={t('common.closeConversation')} tools={<ConversationTools optionsRef={optionsRef} onBrowse={onBrowse} onHistory={peek ? undefined : onHistory} onDelete={onDelete} isSending={isSending} operationBusy={operationBusy} />} />
}

function ConversationOverlays({ libraryMounted, libraryOpen, onExitComplete, onBack, onSelect, chat, disabledReason, goalId, goalOpen, onGoalClose }: Readonly<{
  libraryMounted: boolean
  libraryOpen: boolean
  onExitComplete: () => void
  onBack: () => void
  onSelect: (id: string, label: string, prompt: string) => void
  chat: ChatController
  disabledReason: string | undefined
  goalId: string | null
  goalOpen: boolean
  onGoalClose: () => void
}>) {
  const { t } = useTranslation()
  return <>
    {libraryMounted ? <PromptLibrary visible={libraryOpen} onExitComplete={onExitComplete} onBack={onBack} onSelect={onSelect} suggestions={chat.composerProps.suggestions} hasProAccess={chat.hasProAccess} hasGoogleConnection={chat.hasGoogleConnection} disabledReason={disabledReason} mascotState={conversationMascotState(chat)} /> : null}
    {goalId ? <GoalPageOverlay open={goalOpen} label={t('nav.progress')} backLabel={t('common.back')} onClose={onGoalClose} goalId={goalId} /> : null}
  </>
}

const LOW_WINDOW = 720

function hidesSuggestions(messageCount: number, draft: string, awaitingAnswer: boolean, squeezed: boolean) {
  return (draft !== '' && (messageCount === 0 || squeezed)) || awaitingAnswer
}

function ConversationDesk({ composerProps, disabledReason, messageCount, awaitingAnswer, squeezed, inputSelection, setInputSelection, onSelectIdea, keyboardScroll }: Readonly<{
  composerProps: ChatController['composerProps']
  disabledReason: string | undefined
  messageCount: number
  awaitingAnswer: boolean
  squeezed: boolean
  inputSelection: { start: number; end: number } | undefined
  setInputSelection: (selection: { start: number; end: number } | undefined) => void
  onSelectIdea: (id: string, label: string, prompt: string) => void
  keyboardScroll: ReturnType<typeof useConversationKeyboardScroll>
}>) {
  const [keepsKeyboardClosed] = useState(() => useUIStore.getState().aiConversationOpenedToRead)
  return <Desk>
    <KeyboardAwareSheetScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}><ShellContent><PendingPromptIdea hasDraft={!!composerProps.value} disabledReason={disabledReason} onSelect={onSelectIdea} /></ShellContent>
      <Composer
        inputSelection={inputSelection}
        {...(composerProps.state === 'offline' && messageCount === 0 ? { ...composerProps, limitReason: '' } : composerProps)}
        suggestions={hidesSuggestions(messageCount, composerProps.value, awaitingAnswer, squeezed) ? [] : composerProps.suggestions}
        onChangeValue={value => { setInputSelection(undefined); composerProps.onChangeValue(value) }}
        autoFocus
        keepsKeyboardClosed={keepsKeyboardClosed}
        suggestionLayout={messageCount === 0 && !squeezed ? 'list' : 'line'}
        onInputFocus={keyboardScroll.onComposerFocus}
        onInputBlur={keyboardScroll.onComposerBlur}
      />
    </KeyboardAwareSheetScrollView>
  </Desk>
}

function ThreadFooter({ showPendingReply, steps, lastRole, attachPendingReply, styles }: Readonly<{
  showPendingReply: boolean
  steps: ReturnType<typeof unplannedToolSteps>
  lastRole: ChatMessage['role'] | undefined
  attachPendingReply: (reply: PendingReplyHandle | null) => void
  styles: ReturnType<typeof createStyles>
}>) {
  const { t } = useTranslation()
  return <>
    {showPendingReply || steps.length > 0 ? <ConversationReveal animate style={styles.messageTurn}>
      <View style={styles.messageContent}>
        {showPendingReply ? <PendingReply ref={attachPendingReply} /> : <ThinkingTrace steps={steps} running />}
      </View>
    </ConversationReveal> : null}
    {lastRole ? <Text testID="ai-ai-disclosure" style={[styles.aiDisclaimer, { paddingVertical: 16 }]}>{t('aiDisclosure.notMedicalAdvice')}</Text> : null}
  </>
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

function useAnnounceFocus(ref: { current: Text | null }) {
  useEffect(() => {
    if (Platform.OS === 'android' && ref.current) AccessibilityInfo.sendAccessibilityEvent(ref.current, 'focus')
  }, [ref])
}

function focusLibraryReturn(current: boolean, trigger: View | null) {
  if (!current || !trigger) return;
  trigger.setNativeProps({ hasTVPreferredFocus: true });
  AccessibilityInfo.sendAccessibilityEvent(trigger, 'focus');
}

function openActionTarget({ entityId, actionType, navigate, setSelectedGoalId, setGoalDrawerOpen }: Readonly<{
  entityId: string
  actionType: string
  navigate: ReturnType<typeof useChatNavigation>
  setSelectedGoalId: (id: string) => void
  setGoalDrawerOpen: (open: boolean) => void
}>) {
  if (CHAT_GOAL_ACTION_TYPES.has(actionType)) {
    setSelectedGoalId(entityId);
    setGoalDrawerOpen(true);
    return;
  }
  setGoalDrawerOpen(false);
  navigate({ pathname: "/habits/[id]", params: { id: entityId } });
}

type ThreadScroll = ChatController['threadScroll']

type LastTurn = { id: string; index: number; height: number; fresh: boolean }

function useThreadAutoScroll({ flatListRef, threadScroll, threadFieldFocused, scrollToBottom, lastTurn, viewport }: Readonly<{
  flatListRef: ChatController['flatListRef']
  threadScroll: ThreadScroll
  threadFieldFocused: () => boolean
  scrollToBottom: () => void
  lastTurn: React.RefObject<LastTurn | null>
  viewport: React.RefObject<number>
}>) {
  const proactiveEntryId = useChatStore((state) => state.proactiveEntryId);
  const initialScrollPending = useRef(true);
  const showProactiveEntry = useCallback(() => {
    const entryId = useChatStore.getState().proactiveEntryId;
    if (!entryId || !flatListRef.current) return false;
    threadScroll.stopFollowing();
    flatListRef.current.scrollToOffset({ offset: 0, animated: false });
    initialScrollPending.current = false;
    useChatStore.getState().clearProactiveEntry(entryId);
    return true;
  }, [flatListRef, threadScroll]);
  useEffect(() => { if (!useChatStore.getState().proactiveEntryId) threadScroll.followLatest(); }, [threadScroll]);
  useEffect(() => { showProactiveEntry(); }, [proactiveEntryId, showProactiveEntry]);

  const holdLastTurn = useCallback(() => {
    const turn = lastTurn.current;
    if (!turn?.fresh || !threadScroll.isFollowing() || !threadScroll.holdAtStart(turn.id, turn.height, viewport.current)) return false;
    flatListRef.current?.scrollToIndex({ index: turn.index, viewPosition: 0, animated: false });
    return true;
  }, [flatListRef, lastTurn, threadScroll, viewport]);
  const onContentSizeChange = useCallback(() => {
    if (showProactiveEntry()) return;
    if (!threadScroll.isFollowing()) return;
    if (threadFieldFocused()) return;
    if (holdLastTurn()) return;
    if (initialScrollPending.current) {
      flatListRef.current?.scrollToEnd({ animated: false });
      initialScrollPending.current = false;
    } else scrollToBottom();
  }, [flatListRef, threadFieldFocused, scrollToBottom, showProactiveEntry, threadScroll, holdLastTurn]);
  return { onContentSizeChange, initialScrollPending, holdLastTurn };
}

function conversationScene({ libraryOpen, busy, rest, greeting, lowWindow }: Readonly<{ libraryOpen: boolean; busy: boolean; lowWindow: boolean; rest: ReturnType<typeof conversationRestReason>; greeting: boolean }>) {
  return libraryOpen ? LIBRARY_SCENE : sceneFor(busy, rest, greeting, lowWindow)
}

function underLibraryProps(libraryOpen: boolean) {
  return libraryOpen
    ? { pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const
    : { pointerEvents: 'auto', accessibilityElementsHidden: false, importantForAccessibility: 'auto' } as const
}

function useConversationLibrary(chat: ChatController, closeConversation: () => void, t: ReturnType<typeof useTranslation>['t']) {
  const { sendMessage } = chat;
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryMounted, setLibraryMounted] = useState(false);
  const finishLibraryExit = useCallback(() => setLibraryMounted(false), []);
  const [inputSelection, setInputSelection] = useState<{ start: number; end: number } | undefined>();
  const libraryTrigger = useRef<{ current: View | null } | null>(null);
  const returnFocusVersion = useRef(0);
  const browseHeaderRef = useRef<View>(null);
  const disabledReason = promptDisabledReason(chat, t);
  const openLibrary = (trigger: { current: View | null }) => { returnFocusVersion.current++; Keyboard.dismiss(); libraryTrigger.current = trigger; setLibraryMounted(true); setLibraryOpen(true); };
  const returnToConversation = () => {
    setLibraryOpen(false);
    const version = ++returnFocusVersion.current;
    requestAnimationFrame(() => focusLibraryReturn(version === returnFocusVersion.current, libraryTrigger.current?.current ?? browseHeaderRef.current));
  };
  const selectIdea = (id: string, label: string, prompt: string) => selectPromptIdea({ disabledReason, sendMessage, setLibraryOpen, setInputSelection, returnToConversation }, { id, label, prompt });
  useOverlayBack(true, libraryOpen ? returnToConversation : closeConversation);
  return { libraryOpen, libraryMounted, finishLibraryExit, openLibrary, returnToConversation, selectIdea, inputSelection, setInputSelection, browseHeaderRef, disabledReason };
}

function hasToolTrace(item: ChatMessage): boolean {
  return item.role === 'ai' && Boolean(item.toolSteps?.length)
}

function ThreadEdge({ moved, color }: Readonly<{ moved: boolean; color: string }>) {
  if (!moved) return null
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1, zIndex: 2, backgroundColor: color }} />
}

function useConversationFlags({ chat, askOpen, peek, setPeek, showSuggestions, messageCount, atOpen }: Readonly<{ chat: ChatController; askOpen: boolean; peek: boolean; setPeek: (peek: boolean) => void; showSuggestions: boolean; messageCount: number; atOpen: Parameters<typeof keepsThreadAtLimit>[2] }>) {
  const rest = conversationRestReason(chat)
  const limited = rest === 'conversation.restLimit'
  const [wasLimited, setWasLimited] = useState(limited)
  if (limited !== wasLimited) {
    setWasLimited(limited)
    setPeek(limited && keepsThreadAtLimit(chat, chat.messages, atOpen))
  }
  const layout = conversationLayout({ askOpen, limited, peek, showSuggestions, messageCount })
  const feedMounted = conversationLayout({ askOpen: false, limited, peek, showSuggestions, messageCount }).feed
  const onHistory = limited && messageCount > 0 ? () => setPeek(true) : undefined
  return { rest, limited, layout, feedMounted, feedDisplay: askOpen ? 'none' as const : 'flex' as const, onHistory }
}

type TurnActions = Pick<ChatController, 'streamingMessageId' | 'isTyping' | 'isOnline' | 'sendMessage' | 'handleBreakdownConfirmed' | 'revisePendingOperationForBubble' | 'refreshPendingOperationForBubble' | 'confirmAndExecutePendingOperation' | 'prepareStepUpForBubble' | 'verifyStepUpForBubble' | 'canShowFollowUps'> & { blockAnswerInteraction: BlockAnswerInteraction | undefined }

const ConversationTurn = memo(function ConversationTurn({ item, context, last, streamingMessageId, isTyping, isOnline, blockAnswerInteraction, sendMessage, handleBreakdownConfirmed, revisePendingOperationForBubble, refreshPendingOperationForBubble, confirmAndExecutePendingOperation, prepareStepUpForBubble, verifyStepUpForBubble, canShowFollowUps, claimAnnouncement, initialMessageIds, initialStreamingMessageId, onActionChipClick, styles }: Readonly<TurnActions & {
  item: ChatMessage
  context: MessageContext | undefined
  last: boolean
  claimAnnouncement: (messageId: string) => boolean
  initialMessageIds: ReadonlySet<string>
  initialStreamingMessageId: string | null
  onActionChipClick: (entityId: string, actionType: string) => void
  styles: ReturnType<typeof createStyles>
}>) {
  const { t } = useTranslation()
  return (
    <View style={styles.messageContent}>
      {item.role === 'ai' ? <TurnAnnouncement messageId={item.id} claimAnnouncement={claimAnnouncement} content={getChatCompletionText(item, { ready: t('chat.replyReady'), unreadable: t('chat.unreadableReply') })} complete={!item.restored && (!initialMessageIds.has(item.id) || item.id === initialStreamingMessageId) && item.id !== streamingMessageId && !isTyping} /> : null}
      {item.role === 'ai' && item.plan ? <PlanBlock plan={item.plan} /> : null}
      <MessageBubble
        message={item}
        context={context}
        blockAnswerInteraction={blockAnswerInteraction}
        onSendMessage={sendMessage}
        animateEntry={!item.restored && !initialMessageIds.has(item.id)}
        isStreaming={item.id === streamingMessageId}
        onBreakdownConfirmed={handleBreakdownConfirmed}
        onActionChipClick={onActionChipClick}
        onPendingOperationRevise={revisePendingOperationForBubble}
        onPendingOperationRefresh={refreshPendingOperationForBubble}
        onPendingOperationConfirmExecute={confirmAndExecutePendingOperation}
        onPendingOperationPrepareStepUp={prepareStepUpForBubble}
        onPendingOperationVerifyStepUp={verifyStepUpForBubble}
      />
      {hasToolTrace(item) ? <ThinkingTrace steps={unplannedToolSteps(item.plan, item.toolSteps)} running={false} /> : null}
      {item.proactiveItem ? <ProactiveAction isOnline={isOnline} item={item.proactiveItem} acted={item.proactiveActed ?? false} onSend={sendMessage} /> : null}
      {item.role === 'ai' && last && canShowFollowUps ? <FollowUpChips followUps={item.followUps ?? []} followUpContext={item.followUpContext} onSelect={(text) => void sendMessage(text, 'followUp')} /> : null}
      </View>
  )
})

export function AiConversation({ chat }: Readonly<{ chat: ChatController }>) {
  const { t } = useTranslation();
  const history = useConversationHistory()
  const historyBusy = useChatStore(state => state.conversationBusy)
  const beforeOrder = useChatStore(state => state.conversationBeforeOrder)
  const navigate = useChatNavigation();
  const { currentScheme, currentTheme } = useAppTheme();
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  );
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const setAiConversationOpen = useUIStore((state) => state.setAiConversationOpen);
  const skyRef = useSceneAnchor('sky')
  const { margin } = useScreen();
  const messageStyle = useShellContentStyle(margin);
  const windowHeight = useWindowDimensions().height;
  const lowWindow = windowHeight < LOW_WINDOW;
  const typing = useKeyboardOpen();
  const roomAboveKeyboard = windowHeight - useKeyboardHeight();
  const squeezed = typing && roomAboveKeyboard < LOW_WINDOW;
  const chatAreaRef = useRef<View>(null);
  const chatInputRef = useRef<View>(null);
  const titleRef = useRef<Text>(null);

  useAnnounceFocus(titleRef)

  const {
    flatListRef,
    threadScroll,
    trackCardOperation: trackOperation,
    messages,
    isTyping,
    streamingMessageId,
    composerProps,
    showSuggestions,
    activeSteps,
    canShowFollowUps,
    scrollToBottom,
    revisePendingOperationForBubble,
    refreshPendingOperationForBubble,
    isPendingOperationBusy = false,
    confirmAndExecutePendingOperation,
    prepareStepUpForBubble,
    verifyStepUpForBubble,
  } = chat;
  const pendingVisible = useRef(true);
  const pendingReplyRef = useRef<PendingReplyHandle | null>(null);
  const attachPendingReply = useCallback((reply: PendingReplyHandle | null) => {
    pendingReplyRef.current = reply;
    reply?.setVisible(pendingVisible.current);
  }, []);
  const activePlan = messages.find(message => message.id === streamingMessageId)?.plan
  const traceSteps = unplannedToolSteps(activePlan, activeSteps)
  const { showPendingReply, replyWorking } = getChatReplyState({ isTyping, streamingMessageId, activeStepCount: activeSteps.length, hasPlan: Boolean(activePlan), atMessageLimit: chat.atMessageLimit });
  const announcingWork = useDeferredFlag(replyWorking)

  const keyboardScroll = useConversationKeyboardScroll(flatListRef, threadScroll.isFollowing);
  const { threadFieldFocused } = keyboardScroll;
  const lastTurn = useRef<LastTurn | null>(null);
  const viewport = useRef(0);
  const { onContentSizeChange, initialScrollPending, holdLastTurn } = useThreadAutoScroll({ flatListRef, threadScroll, threadFieldFocused, scrollToBottom, lastTurn, viewport });

  const trackCardOperation: ChatController['trackCardOperation'] = useCallback((operation) => {
    threadScroll.followLatest();
    return trackOperation(operation);
  }, [trackOperation, threadScroll]);


  const announcedMessageIds = useRef(new Set<string>());
  const claimAnnouncement = useCallback((messageId: string) => {
    if (announcedMessageIds.current.has(messageId)) return false;
    announcedMessageIds.current.add(messageId);
    return true;
  }, []);

  const [initialMessageIds] = useState(() => new Set(messages.map((message) => message.id)));
  const [initialStreamingMessageId] = useState(() => streamingMessageId);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const [goalDrawerOpen, setGoalDrawerOpen] = useState(false);
  const closeConversation = useCallback(() => {
    setAiConversationOpen(false);
  }, [setAiConversationOpen]);

  const { libraryOpen, libraryMounted, finishLibraryExit, openLibrary, returnToConversation, selectIdea, inputSelection, setInputSelection, browseHeaderRef, disabledReason } = useConversationLibrary(chat, closeConversation, t);

  const handleActionChipClick = useCallback(
    (entityId: string, actionType: string) => openActionTarget({ entityId, actionType, navigate, setSelectedGoalId, setGoalDrawerOpen }),
    [navigate],
  );

  /* WHY: selectedGoalId keeps the presented sheet mounted until native
     dismissal completes, so onDidDismiss fires and runs the scheduled exit
     action. Sheet owns the close path.
     https://sheet.lodev09.com/guides/navigation */
  const handleGoalDrawerClose = useCallback(() => {
    setGoalDrawerOpen(false);
  }, []);

  const [readContexts] = useState(createMessageContexts)
  const messageContexts = useMemo(() => readContexts(messages), [readContexts, messages])
  const { sendMessage, handleBreakdownConfirmed, blockAnswerInteraction } = useTurnActions(chat)
  const renderMessage = useCallback<ListRenderItem<ChatMessage>>(
    ({ item, index }) => (
      <View style={styles.messageTurn} onLayout={(event) => {
        if (index !== messages.length - 1) return;
        lastTurn.current = { id: item.id, index, height: event.nativeEvent.layout.height, fresh: !item.restored && !initialMessageIds.has(item.id) };
        holdLastTurn();
      }}>
        <ConversationTurn item={item} context={messageContexts[index]} last={index === messages.length - 1} streamingMessageId={streamingMessageId} isTyping={isTyping} isOnline={chat.isOnline} blockAnswerInteraction={blockAnswerInteraction} sendMessage={sendMessage} handleBreakdownConfirmed={handleBreakdownConfirmed} revisePendingOperationForBubble={revisePendingOperationForBubble} refreshPendingOperationForBubble={refreshPendingOperationForBubble} confirmAndExecutePendingOperation={confirmAndExecutePendingOperation} prepareStepUpForBubble={prepareStepUpForBubble} verifyStepUpForBubble={verifyStepUpForBubble} canShowFollowUps={canShowFollowUps}
          claimAnnouncement={claimAnnouncement} initialMessageIds={initialMessageIds} initialStreamingMessageId={initialStreamingMessageId} onActionChipClick={handleActionChipClick} styles={styles} />
      </View>
    ),
    [
      chat.isOnline,
      confirmAndExecutePendingOperation,
      claimAnnouncement,
      handleActionChipClick,
      handleBreakdownConfirmed,
      initialMessageIds,
      holdLastTurn,
      initialStreamingMessageId,
      messages,
      messageContexts,
      canShowFollowUps,
      sendMessage,
      blockAnswerInteraction,
      revisePendingOperationForBubble,
      refreshPendingOperationForBubble,
      prepareStepUpForBubble,
      streamingMessageId,
      isTyping,
      verifyStepUpForBubble,
      styles,
    ],
  );

  const keyExtractor = useCallback((item: ChatMessage) => item.id, []);
  const ask = useAskHost()
  const [threadMoved, setThreadMoved] = useState(false)
  const feedHandlers = useFeedHandlers({ onEdge: setThreadMoved, beforeOrder, historyBusy, threadScroll, history, pendingVisible, pendingReplyRef, keyboardScroll, initialScrollPending, flatListRef })
  const [peek, setPeek] = useState(false)
  const { rest, layout, feedMounted, feedDisplay, onHistory } = useConversationFlags({ chat, askOpen: ask.open, peek, setPeek, showSuggestions, messageCount: messages.length, atOpen: { ids: initialMessageIds, streamingId: initialStreamingMessageId } })
  const underLibrary = underLibraryProps(libraryOpen)

  return (
    <ChatCardOperationContext.Provider value={trackCardOperation}>
    <ask.Provider value={ask.store}>
    <View style={[styles.safeArea, { backgroundColor: tokens.bg }]}>
      <KeyboardAwareView style={styles.content} behavior="padding" avoidKeyboard={ask.open}>
      <View style={styles.content} {...underLibrary}>
        <ConversationHeader optionsRef={browseHeaderRef} peek={peek} onBack={() => setPeek(false)} onClose={closeConversation} onBrowse={() => openLibrary(browseHeaderRef)} onHistory={onHistory} onDelete={history.requestDelete} isSending={chat.isSending} operationBusy={isPendingOperationBusy} />

        <ConversationHistoryFeedback failed={history.failed !== null} busy={historyBusy} onRetry={history.retry} />
        <Text ref={titleRef} testID="conversation-title" accessibilityRole="header" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{t('chat.title')}</Text>
        <Text testID="ai-working-announcement" accessibilityLiveRegion="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{announcingWork ? t('chat.trace.working') : ''}</Text>

        <View ref={skyRef} collapsable={false} style={{ flex: 1, minHeight: squeezed ? 36 : 84 }} />
        <AskSlot />
        {layout.start && !squeezed ? (
          <View ref={chatAreaRef}><ConversationStart rest={rest} limit={{ title: chat.limitTitle, line: chat.limitLine }} pro={chat.hasProAccess} onClose={closeConversation} /></View>
        ) : null}
        {feedMounted ? (
          <View ref={chatAreaRef} style={{ flexGrow: 0, flexShrink: 1, minHeight: 56, maxHeight: '66%', display: feedDisplay }}>
            <PlanAnnouncements messages={messages} />
            <ThreadEdge moved={threadMoved} color={tokens.hairlineStrong} />
            <PendingActionRows.Provider value={feedHandlers.rows}>
              <KeyboardAwareFlatList
                ref={flatListRef}
                data={messages}
                maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
                renderItem={renderMessage}
                keyExtractor={keyExtractor}
                contentContainerStyle={[styles.messageList, messageStyle]}
                showsVerticalScrollIndicator={false}
                onContentSizeChange={onContentSizeChange}
                onScroll={feedHandlers.onScroll}
                onScrollBeginDrag={feedHandlers.onScrollBeginDrag}
                onScrollEndDrag={feedHandlers.onScrollEndDrag}
                onMomentumScrollEnd={feedHandlers.onMomentumScrollEnd}
                scrollEventThrottle={16}
                onLayout={(event) => { viewport.current = event.nativeEvent.layout.height; feedHandlers.onLayout(); }}
                ListFooterComponent={<ThreadFooter showPendingReply={showPendingReply} steps={traceSteps} lastRole={messages.at(-1)?.role} attachPendingReply={attachPendingReply} styles={styles} />}
                accessibilityLabel={t("chat.title")}
                accessibilityState={{ busy: replyWorking || isPendingOperationBusy }}
              />
            </PendingActionRows.Provider>
          </View>
        ) : null}

        {layout.desk ? <View ref={chatInputRef}><ConversationDesk composerProps={composerProps} disabledReason={disabledReason} messageCount={messages.length} awaitingAnswer={messageAwaitsAnswer(messages.at(-1))} squeezed={squeezed} inputSelection={inputSelection} setInputSelection={setInputSelection} onSelectIdea={selectIdea} keyboardScroll={keyboardScroll} /></View> : null}
        <SceneSlot scene={conversationScene({ libraryOpen, lowWindow, busy: replyWorking || showPendingReply, rest, greeting: showSuggestions && messages.length === 0 })} />
      </View>
      </KeyboardAwareView>

      <ConversationOverlays libraryMounted={libraryMounted} libraryOpen={libraryOpen} onExitComplete={finishLibraryExit} onBack={returnToConversation} onSelect={selectIdea} chat={chat} disabledReason={disabledReason} goalId={selectedGoalId} goalOpen={goalDrawerOpen} onGoalClose={handleGoalDrawerClose} />
      <ConfirmSheet open={history.confirmationOpen} title={t('chat.conversation.deleteTitle')} message={t('chat.conversation.deleteBody')} confirmLabel={t('chat.conversation.delete')} destructive onCancel={history.cancelDelete} onConfirm={() => { void history.confirmDelete() }} />
    </View>
    </ask.Provider>
    </ChatCardOperationContext.Provider>
  );
}
