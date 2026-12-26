import type { BreakdownCard, ChatStoreState } from '../stores/chat-store'
import type { SuggestedSubHabit } from '../types/chat'
import { createBreakdownDrafts } from './breakdown-suggestion-core'
import type { StateHook } from './state-adapter'

export interface BreakdownCardAdapters {
  useCallback: <Callback extends (...args: never[]) => unknown>(callback: Callback, dependencies: readonly unknown[]) => Callback
  useState: StateHook
  useChatStore: <Value>(select: (state: ChatStoreState) => Value) => Value
}

/** The rows and the answer of one list of steps. The chat store holds them for a card of a message, so a card with an answer stays closed when the conversation opens again. */
export function createUseBreakdownCard({ useCallback, useState, useChatStore }: BreakdownCardAdapters) {
  return function useBreakdownCard(subHabits: readonly SuggestedSubHabit[], cardKey: string | undefined): [BreakdownCard, (change: (card: BreakdownCard) => Partial<BreakdownCard>) => void] {
    const [own, setOwn] = useState<BreakdownCard>(() => ({ habits: createBreakdownDrafts(subHabits), results: {}, rejected: false, createAsParent: false, isSubmitting: false }))
    const saved = useChatStore(state => cardKey === undefined ? undefined : state.breakdownCards[cardKey])
    const changeSaved = useChatStore(state => state.changeBreakdownCard)
    const change = useCallback((next: (card: BreakdownCard) => Partial<BreakdownCard>) => {
      if (cardKey === undefined) setOwn(card => ({ ...card, ...next(card) }))
      else changeSaved(cardKey, card => ({ ...card ?? own, ...next(card ?? own) }))
    }, [cardKey, changeSaved, own])
    return [saved ?? own, change]
  }
}
