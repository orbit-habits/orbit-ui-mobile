import { describe, expect, it, vi } from 'vitest'
import { createChatThreadScroll } from '@orbit/shared/hooks/chat-thread-scroll-core'
import { followThread } from '@/components/chat/thread-follow'

function setup(turns: Array<{ id: string; top: number; height: number; initial?: boolean }>, windowHeight: number) {
  const feed = document.createElement('div')
  Object.defineProperty(feed, 'clientHeight', { value: windowHeight })
  feed.getBoundingClientRect = () => ({ top: 100, height: windowHeight }) as DOMRect
  feed.scrollTo = vi.fn() as unknown as typeof feed.scrollTo
  for (const turn of turns) {
    const article = document.createElement('article')
    article.dataset.id = turn.id
    if (turn.initial) article.dataset.initial = 'true'
    article.getBoundingClientRect = () => ({ top: 100 + turn.top, height: turn.height }) as DOMRect
    feed.append(article)
  }
  return feed
}

describe('thread follow', () => {
  it('stops at the first line of a new answer that is higher than the window, and follows the end of a short one', () => {
    const scroll = createChatThreadScroll()
    const toEnd = vi.fn()
    followThread(setup([{ id: 'a', top: 400, height: 300 }], 500), scroll, toEnd)
    expect(toEnd).toHaveBeenCalledTimes(1)

    const tall = setup([{ id: 'a', top: 0, height: 80 }, { id: 'b', top: 400, height: 900 }], 500)
    followThread(tall, scroll, toEnd)
    expect(tall.scrollTo).toHaveBeenCalledWith({ top: 388, behavior: 'auto' })
    expect(toEnd).toHaveBeenCalledTimes(1)
    expect(scroll.isFollowing()).toBe(false)
    followThread(tall, scroll, toEnd)
    expect(tall.scrollTo).toHaveBeenCalledTimes(1)
  })

  it('keeps following the end of an answer that the person scrolled to, and of an old answer', () => {
    const scroll = createChatThreadScroll()
    const toEnd = vi.fn()
    followThread(setup([{ id: 'old', top: 0, height: 900, initial: true }], 500), scroll, toEnd)
    expect(toEnd).toHaveBeenCalledTimes(1)
    const tall = setup([{ id: 'b', top: 400, height: 900 }], 500)
    followThread(tall, scroll, toEnd)
    scroll.recordScroll(900, 900)
    followThread(tall, scroll, toEnd)
    expect(tall.scrollTo).toHaveBeenCalledTimes(1)
    expect(toEnd).toHaveBeenCalledTimes(2)
  })
})
