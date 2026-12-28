import { loadModule } from '../utils/load-module'
import { API } from '../api/endpoints'
import type { ConversationPage } from '../types/conversation'
import type { ChatStoreState } from '../stores/chat-store'
import type { ChatClientContext, ChatMessage } from '../types/chat'

export interface ConversationCursor { conversationId?: string; beforeOrder?: number | string }

export function conversationPagePath(clientContext: ChatClientContext, cursor: ConversationCursor = {}): string {
  const query = new URLSearchParams({ pageSize: '40', clientContext: JSON.stringify(clientContext) })
  if (cursor.conversationId) query.set('conversationId', cursor.conversationId)
  if (cursor.beforeOrder !== undefined) query.set('beforeOrder', String(cursor.beforeOrder))
  return `${API.chat.latestConversation}?${query.toString()}`
}

interface HistoryAdapter {
  onModuleLoadError: (error: unknown) => void
  getState: () => ChatStoreState
  setState: (patch: Partial<ChatStoreState>) => void
  getAccountGeneration: () => number
  read: (cursor: ConversationCursor) => Promise<ConversationPage | null>
  remove: (id: string) => Promise<void>
  subscribe?: (listener: () => void) => () => void
}

export interface ConversationHistory {
  latest: (refresh?: boolean) => Promise<boolean>
  earlier: () => Promise<boolean>
  remove: () => Promise<boolean>
  isReady: () => boolean
  prepareSend: () => Promise<boolean>
  /**
   * Reads the newest page of a loaded conversation after a turn or a delete on another device. A reply on its way, a read
   * or a delete on this device goes first, and the read waits until it ends. Earlier pages and the open cards of the
   * turns that stay keep their place.
   */
  sync: () => Promise<boolean>
}

const isLocalLine = (message: ChatMessage) => Boolean(message.proactiveItem) || message.id.startsWith('daily-summary-')

function mergeNewestPage(current: ChatMessage[], newest: ChatMessage[]): { messages: ChatMessage[]; keepsEarlier: boolean } {
  const byId = new Map(current.map(message => [message.id, message]))
  const thread = current.filter(message => !isLocalLine(message))
  const first = newest[0] ? thread.findIndex(message => message.id === newest[0]!.id) : -1
  const earlier = first > 0 ? thread.slice(0, first) : []
  return {
    messages: [...current.filter(isLocalLine), ...earlier, ...newest.map(message => byId.get(message.id) ?? message)],
    keepsEarlier: earlier.length > 0,
  }
}

export function createConversationHistory(adapter: HistoryAdapter): ConversationHistory {
  let job: { generation: number; epoch: number; promise: Promise<boolean> } | undefined
  function run(operation: (isCurrent: () => boolean) => Promise<boolean>): Promise<boolean> {
    const generation = adapter.getAccountGeneration()
    const epoch = adapter.getState().conversationEpoch
    if (job?.generation === generation && job.epoch === epoch) return job.promise
    const isCurrent = () => generation === adapter.getAccountGeneration() && epoch === adapter.getState().conversationEpoch
    adapter.setState({ conversationBusy: true })
    const promise = Promise.resolve().then(() => operation(isCurrent)).finally(() => {
      if (isCurrent()) adapter.setState({ conversationBusy: false })
      if (job?.promise === promise) job = undefined
    })
    job = { generation, epoch, promise }
    return promise
  }
  function latest(refresh = false): Promise<boolean> {
    const snapshot = adapter.getState()
    if (!refresh && snapshot.conversationLoaded && !snapshot.conversationBusy) return Promise.resolve(false)
    if (snapshot.replyActive || snapshot.isTyping) return Promise.resolve(false)
    return run(async isCurrent => {
      const { restoreConversationPage } = await loadModule(() => import('./conversation-restore'), adapter.onModuleLoadError)
      if (!isCurrent()) return false
      const messagesBeforeRead = adapter.getState().messages
      const page = await adapter.read({})
      if (!isCurrent() || adapter.getState().messages !== messagesBeforeRead) return false
      const messages = page ? restoreConversationPage(page) : null
      if (!page && snapshot.serverConversationId) {
        adapter.setState({ messages: [], conversationId: null, serverConversationId: null,
          conversationBeforeOrder: null, dismissedOfferKeys: [], conversationLoaded: true })
        return false
      }
      adapter.setState({ conversationLoaded: true, ...(page && messages ? {
        conversationId: page.conversationId, serverConversationId: page.conversationId,
        conversationBeforeOrder: page.beforeOrder,
        messages: [...messagesBeforeRead.filter(message => message.proactiveItem || message.id.startsWith('daily-summary-')), ...messages],
      } : {}) })
      return Boolean(page)
    })
  }
  function earlier(): Promise<boolean> {
    const snapshot = adapter.getState()
    if (!snapshot.serverConversationId || snapshot.conversationBeforeOrder === null || snapshot.conversationBusy) return Promise.resolve(false)
    return run(async isCurrent => {
      const { restoreConversationPage } = await loadModule(() => import('./conversation-restore'), adapter.onModuleLoadError)
      if (!isCurrent()) return false
      const page = await adapter.read({ conversationId: snapshot.serverConversationId!, beforeOrder: snapshot.conversationBeforeOrder! })
      if (!isCurrent() || !page || page.conversationId !== snapshot.serverConversationId) return false
      const current = adapter.getState().messages
      const ids = new Set(current.map(message => message.id))
      adapter.setState({ messages: [...restoreConversationPage(page).filter(message => !ids.has(message.id)), ...current], conversationBeforeOrder: page.beforeOrder })
      return true
    })
  }
  async function remove(): Promise<boolean> {
    const snapshot = adapter.getState()
    if (!snapshot.serverConversationId || snapshot.conversationBusy || snapshot.replyActive || snapshot.isTyping || snapshot.queuedPrompts.length) return false
    return run(async isCurrent => {
      await adapter.remove(snapshot.serverConversationId!)
      if (!isCurrent()) return false
      adapter.setState({ messages: [], conversationId: null, serverConversationId: null, conversationBeforeOrder: null,
        dismissedOfferKeys: [], proactiveEntryId: null, proactiveOutcomes: {}, conversationLoaded: true,
        conversationBusy: false, conversationEpoch: snapshot.conversationEpoch + 1 })
      return true
    })
  }
  let syncWaits = false
  let syncRunning = false
  // WHY: a message of this device stands in the thread before its reply begins, while its send still waits for the first checks. https://github.com/orbit-habits/orbit-tickets/issues/3192
  const sendOnItsWay = (messages: ChatMessage[]) => {
    const last = messages.filter(message => !isLocalLine(message)).at(-1)
    return last?.role === 'user' && !last.id.startsWith('stored-')
  }
  const replyOnItsWay = (state: ChatStoreState) => state.replyActive || state.isTyping || state.streamingMessageId !== null || sendOnItsWay(state.messages)
  let watching = false
  const watchReplyEnd = () => adapter.subscribe?.(() => {
    const state = adapter.getState()
    // WHY: the end of a read changes the state before its job leaves, so the waiting sync starts after it. https://developer.mozilla.org/en-US/docs/Web/API/Window/queueMicrotask
    if (canResume(state)) queueMicrotask(() => { if (canResume(adapter.getState())) void sync() })
  })
  function canResume(state: ChatStoreState) {
    return syncWaits && !syncRunning && !replyOnItsWay(state) && !state.conversationBusy
  }
  async function sync(): Promise<boolean> {
    if (!watching) { watching = true; watchReplyEnd() }
    const snapshot = adapter.getState()
    if (!snapshot.conversationLoaded && !snapshot.conversationBusy) return false
    if (syncRunning || replyOnItsWay(snapshot) || snapshot.conversationBusy) {
      syncWaits = true
      return false
    }
    syncWaits = false
    syncRunning = true
    try {
      return await run(async isCurrent => {
        const { restoreConversationPage } = await loadModule(() => import('./conversation-restore'), adapter.onModuleLoadError)
        if (!isCurrent()) return false
        const before = adapter.getState()
        const page = await adapter.read({})
        const now = adapter.getState()
        if (!isCurrent()) return false
        if (now.messages !== before.messages || replyOnItsWay(now)) {
          syncWaits = true
          return false
        }
        if (!page) {
          if (!now.serverConversationId) return false
          adapter.setState({ messages: now.messages.filter(isLocalLine), conversationId: null, serverConversationId: null,
            conversationBeforeOrder: null, dismissedOfferKeys: [] })
          return true
        }
        const sameConversation = page.conversationId === now.serverConversationId
        const merged = mergeNewestPage(sameConversation ? now.messages : now.messages.filter(isLocalLine), restoreConversationPage(page))
        adapter.setState({
          conversationId: page.conversationId, serverConversationId: page.conversationId,
          conversationBeforeOrder: merged.keepsEarlier ? now.conversationBeforeOrder : page.beforeOrder,
          ...(sameConversation ? {} : { dismissedOfferKeys: [] }),
          messages: merged.messages,
        })
        return true
      })
    } catch {
      // WHY: a failed read leaves the thread as it is, and the next event or the next return to the front reads again. https://github.com/orbit-habits/orbit-tickets/issues/3192
      return false
    } finally {
      syncRunning = false
      if (canResume(adapter.getState())) void sync()
    }
  }
  async function prepareSend(): Promise<boolean> {
    const generation = adapter.getAccountGeneration()
    const snapshot = adapter.getState()
    if (!snapshot.conversationLoaded || snapshot.conversationBusy) await latest()
    return generation === adapter.getAccountGeneration()
  }
  return { latest, earlier, remove, prepareSend, sync, isReady: () => adapter.getState().conversationLoaded && !adapter.getState().conversationBusy }
}

export function prepareConversationSend(
  history: ConversationHistory,
  conversation: { aiConversationOpen: boolean; setAiConversationOpen: (open: boolean) => void },
  onFailure: () => void,
): true | Promise<boolean> {
  if (!conversation.aiConversationOpen) conversation.setAiConversationOpen(true)
  if (history.isReady()) return true
  return history.prepareSend().catch(() => { onFailure(); return false })
}
