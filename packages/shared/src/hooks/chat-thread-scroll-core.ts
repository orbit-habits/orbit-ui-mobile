export interface ChatThreadScroll {
  followLatest: (currentOffset?: number) => void
  stopFollowing: () => void
  holdPosition: () => void
  isFollowing: () => boolean
  recordScroll: (offset: number, bottomOffset: number) => void
  /** True once for a new answer that is higher than the window, while the person did not scroll: the thread then stops at the start of that answer and does not follow its end. */
  holdAtStart: (turnId: string, turnHeight: number, viewportHeight: number) => boolean
}

export function createChatThreadScroll(): ChatThreadScroll {
  let following = true
  let previousOffset: number | null = null
  let heldTurn: string | null = null

  return {
    followLatest: (currentOffset) => {
      following = true
      previousOffset = currentOffset ?? previousOffset
    },
    stopFollowing: () => { following = false; previousOffset = null },
    holdPosition: () => {
      following = false
    },
    isFollowing: () => {
      return following
    },
    recordScroll: (offset, bottomOffset) => {
      if (previousOffset !== null && offset < previousOffset) following = false
      if (bottomOffset - offset <= 1) following = true
      previousOffset = offset
    },
    holdAtStart: (turnId, turnHeight, viewportHeight) => {
      if (!following || heldTurn === turnId || turnHeight <= viewportHeight) return false
      heldTurn = turnId
      following = false
      previousOffset = null
      return true
    },
  }
}
