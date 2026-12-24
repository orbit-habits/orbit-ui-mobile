import type { ChatThreadScroll } from '@orbit/shared/hooks/chat-thread-scroll-core'

const START_GAP = 12

/** Follows the end of the thread, except for a new answer that is higher than the window: the thread then stops at the first line of that answer. */
export function followThread(feed: HTMLElement, threadScroll: ChatThreadScroll, scrollToBottom: () => void) {
  if (!threadScroll.isFollowing()) return
  const turns = feed.querySelectorAll<HTMLElement>('article')
  const last = turns.item(turns.length - 1) as HTMLElement | null
  if (!last) return
  const box = last.getBoundingClientRect()
  const { id, initial } = last.dataset
  if (id && !initial && threadScroll.holdAtStart(id, box.height, feed.clientHeight)) {
    const top = box.top - feed.getBoundingClientRect().top + feed.scrollTop
    feed.scrollTo({ top: Math.max(0, top - START_GAP), behavior: 'auto' })
    return
  }
  scrollToBottom()
}
