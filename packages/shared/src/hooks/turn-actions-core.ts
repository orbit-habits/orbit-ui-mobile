import type { BlockAnswerInteraction, BlockAnswerRequest } from '../chat/block-answer'
import type { StateHook } from './state-adapter'

export interface TurnActionSource {
  sendMessage: (...args: never[]) => unknown
  handleBreakdownConfirmed: () => void
  blockAnswerInteraction?: BlockAnswerInteraction
}

export type TurnActionsOf<Chat extends TurnActionSource> = Pick<Chat, 'sendMessage' | 'handleBreakdownConfirmed'> & { blockAnswerInteraction: BlockAnswerInteraction | undefined }

interface TurnActionAdapters {
  useLayoutEffect: (effect: () => void) => void
  useMemo: <Value>(create: () => Value, dependencies: readonly unknown[]) => Value
  useRef: <Value>(initial: Value) => { current: Value }
  useState: StateHook
}

const ACTIONS: ReadonlySet<string> = new Set(['send', 'close'] satisfies (keyof BlockAnswerInteraction)[])

function sameState(before: BlockAnswerInteraction, after: BlockAnswerInteraction): boolean {
  const facts = (interaction: BlockAnswerInteraction) => Object.entries(interaction).filter(([key]) => !ACTIONS.has(key))
  const values = new Map<string, unknown>(facts(after))
  return facts(before).length === values.size && facts(before).every(([key, value]) => values.has(key) && values.get(key) === value) && !before.close === !after.close
}

/** The actions that a turn can start. The composer makes them again for each streamed word, so a turn holds one lasting function that always calls the newest one. */
export function createUseTurnActions({ useLayoutEffect, useMemo, useRef, useState }: TurnActionAdapters) {
  return function useTurnActions<Chat extends TurnActionSource>(chat: Chat): TurnActionsOf<Chat> {
    const newest = useRef<TurnActionSource>(chat)
    useLayoutEffect(() => { newest.current = chat })
    const [lasting] = useState(() => ({
      sendMessage: (...args: never[]) => newest.current.sendMessage(...args),
      handleBreakdownConfirmed: () => newest.current.handleBreakdownConfirmed(),
      send: (request: BlockAnswerRequest) => newest.current.blockAnswerInteraction!.send(request),
      close: (blockId: string) => newest.current.blockAnswerInteraction!.close!(blockId),
    }))
    const now = chat.blockAnswerInteraction
    const [kept, setKept] = useState(() => now)
    const same = kept && now ? sameState(kept, now) : kept === now
    if (!same) setKept(now)
    const state = same ? kept : now
    const blockAnswerInteraction = useMemo(() => state && { ...state, send: lasting.send, close: state.close && lasting.close }, [state, lasting])
    return { sendMessage: lasting.sendMessage, handleBreakdownConfirmed: lasting.handleBreakdownConfirmed, blockAnswerInteraction }
  }
}
