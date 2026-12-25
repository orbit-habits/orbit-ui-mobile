import { prepareChatRequest, type ChatStoreState } from '../stores/chat-store'
import type { ChatMessage } from '../types/chat'
import { hasComposerContent, type ComposerProps } from '../contracts/composer'

export function isComposerEditable(state: ComposerProps['state']): boolean {
  return state === 'idle' || state === 'sending'
}

function isComposerVoiceVisible(props: ComposerProps): boolean {
  return Boolean(props.onVoice) && (props.state === 'atLimit' || props.state === 'recording' || props.state === 'transcribing'
    || !hasComposerContent(props.value, props.attachments))
}

export function buildComposerPrimaryControl(props: ComposerProps): {
  kind: 'send' | 'stop' | 'microphone' | 'retry'; label: string; disabled: boolean; accented: boolean; onSelect: () => void
} {
  if (props.onRetry && props.state === 'idle') {
    return { kind: 'retry', label: props.words.retry, disabled: false, accented: false, onSelect: props.onRetry }
  }
  if (isComposerVoiceVisible(props) && props.onVoice) {
    const onVoice = props.onVoice
    const recording = props.state === 'recording'
    const active = recording || props.state === 'transcribing'
    const disabled = props.state !== 'idle' && props.state !== 'atLimit' && !recording
    return {
      kind: active ? 'stop' : 'microphone',
      label: props.voiceWords[active ? 'stop' : 'start'],
      disabled, accented: recording,
      onSelect: () => { if (!disabled) onVoice() },
    }
  }
  const canSend = isComposerEditable(props.state) && hasComposerContent(props.value, props.attachments)
  return {
    kind: 'send', label: props.words.send,
    disabled: !canSend, accented: canSend || props.state === 'sending',
    onSelect: () => { if (canSend) props.onSend() },
  }
}

export function submitComposerFromKeyboard(props: ComposerProps): void {
  const action = buildComposerPrimaryControl(props)
  if (action.kind === 'send' || action.kind === 'retry') action.onSelect()
}

type ComposerAction = { id: string; label: string; icon: string; disabled?: boolean }

export function buildComposerControls(props: ComposerProps): {
  disabled: boolean; label: string; items: ComposerAction[]
} {
  const inputDisabled = props.state !== 'idle'
  const disabled = inputDisabled && !(props.state === 'atLimit' && props.onVoice)
  const items = [
    ...(props.onAttachImage ? [{ id: 'image', label: props.attachWords.image, icon: 'photo', disabled: inputDisabled }] : []),
    ...(props.onAttachFile ? [{ id: 'file', label: props.attachWords.file, icon: 'file', disabled: inputDisabled }] : []),
  ]
  return { disabled, label: props.words.actions, items }
}

export function selectComposerAction(props: ComposerProps, id: string): void {
  if (id === 'image') props.onAttachImage?.()
  if (id === 'file') props.onAttachFile?.()
}

export function promptDisabledReason(state: {
  allowanceReason?: string; isOnline: boolean; dailyBudgetReached?: boolean; atMessageLimit: boolean; aiMessagesLimit: number; isSending: boolean
}, translate: (key: string, values?: { allowance: number }) => string): string | undefined {
  if (state.isOnline === false) return translate('shell.composer.offline.reason')
  if (state.dailyBudgetReached) return translate('chat.dailyBudgetReached')
  if (state.atMessageLimit) return state.allowanceReason ?? translate('shell.composer.limit.reason', { allowance: state.aiMessagesLimit })
  return state.isSending ? translate('shell.composer.busy.reason') : undefined
}

type ConversationAvailability = { isOnline: boolean; dailyBudgetReached?: boolean; atMessageLimit: boolean }

/** The reason the AI is unavailable, as the key of its first-person sentence: offline, or at the message or daily limit. */
export function conversationRestReason(state: ConversationAvailability): 'todayAstra.guided.offline' | 'conversation.restLimit' | null {
  if (!state.isOnline) return 'todayAstra.guided.offline'
  return state.dailyBudgetReached === true || state.atMessageLimit ? 'conversation.restLimit' : null
}

/** True when the message that used the last of the allowance came while this conversation was open, so its answer stays on the screen. A refusal of the daily budget has no answer to keep. */
export function keepsThreadAtLimit(state: { dailyBudgetReached?: boolean }, messages: readonly Pick<ChatMessage, 'id' | 'restored'>[], atOpen: { ids: ReadonlySet<string>; streamingId: string | null }): boolean {
  const last = messages.at(-1)
  return !state.dailyBudgetReached && last !== undefined && !last.restored && (last.id === atOpen.streamingId || !atOpen.ids.has(last.id))
}

type AiAllowance = { aiMessagesUsed?: number; aiMessagesLimit?: number; hasProAccess?: boolean }

/** The AI messages a person may use in the period. A profile that does not name the limit gets the limit of its plan. */
export function resolveAiMessagesLimit(profile: AiAllowance | undefined): number {
  return profile?.aiMessagesLimit ?? (profile?.hasProAccess ? 50 : 5)
}

/** The reason the AI rests for the person, from the connection and the profile alone. Hoje and Calendário read it. The conversation adds its own daily budget to the same mapping. */
export function getOrbitRest(state: { isOnline: boolean; profile: AiAllowance | undefined }): ReturnType<typeof conversationRestReason> {
  return conversationRestReason({ isOnline: state.isOnline, atMessageLimit: (state.profile?.aiMessagesUsed ?? 0) >= resolveAiMessagesLimit(state.profile) })
}

/** Orbit rests on the conversation while the AI is unavailable. */
export function conversationMascotState(state: ConversationAvailability): 'parado' | 'descansando' {
  return conversationRestReason(state) ? 'descansando' : 'parado'
}

export function findPromptSlot(prompt: string): { start: number; end: number } | null {
  const slot = /\{[^{}]+\}/u.exec(prompt)
  return slot ? { start: slot.index, end: slot.index + slot[0].length } : null
}

export function preparePromptTemplate(chat: Pick<ChatStoreState, 'draft' | 'setDraft' | 'setContextualSuggestion'>, request: { id: string; label: string; prompt: string }): ReturnType<typeof findPromptSlot> {
  const slot = findPromptSlot(request.prompt)
  if (!slot) return null
  const hasDraft = Boolean(chat.draft)
  prepareChatRequest(chat, { ...request, id: `prompt-library:${request.id}` })
  return hasDraft ? null : slot
}
