import { appStyleSource } from '@/__tests__/support/app-style-source'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import { createRef } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import en from '@orbit/shared/i18n/en.json'
import { makeHeldHabitMessage, makePendingAgentOperation } from '@orbit/shared/test-support/chat-fixtures'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AstraConversation } from '@/components/chat/conversation'
import { useChatStore } from '@/stores/chat-store'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { endEntrances, loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/shell/composer', () => ({ Composer: () => null }))

type ChatController = Parameters<typeof AstraConversation>[0]['chat']
function createChat(): ChatController {
  return {
    threadScroll: createChatThreadScroll(), scrollToBottom: vi.fn(), chatContainerRef: createRef<HTMLDivElement>(),
    messages: [{ id: 'question', role: 'user', content: 'Plan my morning', timestamp: new Date() }],
    activeSteps: [], showSuggestions: false, isTyping: true, streamingMessageId: null,
    canShowFollowUps: false, sendMessage: vi.fn(), composerProps: { suggestions: [], state: 'sending' },
  } as unknown as ChatController
}

describe('Astra pending reply geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(appStyleSource(source), { from: source })).css
  })
  // WHY: no history read starts while Orbit answers. A read has no server here, so its error would move the thread in the middle of a measure. https://github.com/orbit-habits/orbit-ui-mobile/blob/main/packages/shared/src/chat/conversation-history.ts
  beforeEach(() => useChatStore.setState({ isTyping: true }))
  afterEach(cleanup)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each([390, 1336])('gives a waiting change the whole width of the thread at %s', async width => {
    const change = { entityId: 'read', entityName: 'Read', field: 'title', oldValue: 'Read ten pages', newValue: 'Read five', proposedValue: 'Read five', valueType: 'string', isEditable: true }
    const operation = makePendingAgentOperation({ capabilityId: 'habits.write', actionKey: 'updateHabit', changeTargetCount: 1, changes: [],
      items: [{ itemId: '0', entityId: 'read', entityName: 'Read', entityEmoji: '📖', stateFingerprint: 'a', fields: [change] }] })
    const chat = { ...createChat(), isTyping: false, confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(), messages: [makeHeldHabitMessage({ pendingOperations: [operation] })] }
    const { container, findByText } = render(<QueryClientProvider client={new QueryClient()}><NextIntlClientProvider locale="en" messages={en}><AstraConversation chat={chat} /></NextIntlClientProvider></QueryClientProvider>)
    expect((await findByText(/Read five/, { selector: 'strong' })).textContent).toBe('📖 Read five')
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="height:844px">${container.innerHTML}</div>`)
      const measured = await page.locator('.k-band strong').evaluate((line) => ({
        lines: Math.round(line.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(line).lineHeight)),
        width: line.getBoundingClientRect().width, thread: line.closest('.cv-turn')!.getBoundingClientRect().width,
      }))
      expect(measured.lines).toBe(1)
      expect(measured.width).toBeGreaterThan(measured.thread * 0.8)
    } finally { await page.close() }
  })

  it.each([412, 1352].flatMap(width => [false, true].map(reduced => ({ width, reduced }))))('keeps the paused working line visible after a layout-only reveal at $width, reduced motion $reduced', async ({ width, reduced }) => {
    const chat = createChat()
    const { container, getByRole } = render(<NextIntlClientProvider locale="en" messages={en}><AstraConversation chat={chat} /></NextIntlClientProvider>)
    const feed = getByRole('feed')
    Object.defineProperties(feed, { scrollHeight: { value: 1400 }, clientHeight: { value: 500 } })
    await act(async () => {
      for (const offset of [900, 600]) {
        feed.scrollTop = offset
        fireEvent.scroll(feed)
      }
    })
    expect(chat.threadScroll.isFollowing()).toBe(false)
    expect(container.querySelector<HTMLElement>('[data-astra-pending]')!.style.animationPlayState).toBe('paused')
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: reduced ? 'reduce' : 'no-preference' })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark" style="height:1000px;max-width:740px;margin-inline:auto">${container.innerHTML}</div>`)
      await page.evaluate(() => {
        const feed = document.querySelector<HTMLElement>('[role="feed"]')!
        feed.style.transitionProperty = 'none'
        feed.style.flex = 'none'
        feed.style.height = '500px'
        feed.style.overflowAnchor = 'none'
        const content = feed.firstElementChild as HTMLElement
        content.style.minHeight = '1368px'
        content.style.alignContent = 'end'
        feed.scrollTop = 600
      })
      const before = await page.locator('[data-astra-pending] p').boundingBox()
      const collapsed = await page.locator('[role="feed"]').boundingBox()
      expect(before!.y).toBeGreaterThan(collapsed!.y + collapsed!.height)
      const revealed = await page.locator('[role="feed"]').evaluate(element => {
        const feed = element as HTMLElement
        feed.style.maxHeight = 'none'
        feed.style.height = '780px'
        const dots = feed.querySelector<HTMLElement>('[data-astra-pending] p')!
        const mark = dots.parentElement!
        for (const animation of dots.getAnimations()) animation.finish()
        const line = dots.getBoundingClientRect()
        const viewport = feed.getBoundingClientRect()
        return { scrollTop: feed.scrollTop, inside: line.top >= viewport.top && line.bottom <= viewport.bottom, opacity: getComputedStyle(dots).opacity, playState: mark.style.animationPlayState }
      })
      expect(revealed).toEqual({ scrollTop: 600, inside: true, opacity: '1', playState: 'paused' })
      expect(chat.threadScroll.isFollowing()).toBe(false)
      expect(chat.scrollToBottom).not.toHaveBeenCalled()
    } finally { await page.close() }
  })

  it.each([412, 1352].flatMap(width => ['light', 'dark'].flatMap(theme => [false, true].map(reduced => ({ width, theme, reduced })))))('reserves the reply start at $width in $theme, reduced motion $reduced', async ({ width, theme, reduced }) => {
    const chat = createChat()
    const content = () => <NextIntlClientProvider locale="en" messages={en}>
      <div style={{ width: '100%', maxWidth: 740, marginInline: 'auto', height: 915 }}><AstraConversation chat={chat} /></div>
    </NextIntlClientProvider>
    const { container, rerender } = render(content())
    expect(container.querySelector('[data-astra-pending]')).not.toBeNull()
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: reduced ? 'reduce' : 'no-preference' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', theme as 'light' | 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<style>${stylesheet}
        .${theme} { ${variables} }</style><div class="${theme}" style="background:var(--bg)">${container.innerHTML}</div>`)
      await loadAppFonts(page)
      const pending = page.locator('[data-astra-pending]')
      const position = await pending.boundingBox()
      expect(position).not.toBeNull()
      expect(await pending.getAttribute('aria-hidden')).toBe('true')
      expect(await page.locator('[data-astra-pending]').count()).toBe(1)
      expect(position!.height).toBeGreaterThan(0)
      const animation = await pending.evaluate(element => {
        const line = element.querySelector('p')!
        return { name: getComputedStyle(line).animationName, duration: getComputedStyle(line).animationDuration, iterations: getComputedStyle(line).animationIterationCount, opacity: getComputedStyle(line).opacity, foreground: getComputedStyle(line).color, background: getComputedStyle(element.closest('.light, .dark')!).backgroundColor, clipped: line.scrollWidth > line.clientWidth + 1 }
      })
      expect(animation.clipped).toBe(false)
      expect(contrastOnSurface(animation.foreground, [animation.background])).toBeGreaterThanOrEqual(3)
      if (reduced) {
        expect(parseFloat(animation.duration)).toBeLessThanOrEqual(0.01)
      } else {
        expect(animation.name).not.toBe('none')
        expect(Number(animation.iterations)).toBe(1)
        expect(parseFloat(animation.duration)).toBeLessThanOrEqual(5)
      }
      chat.isTyping = false
      chat.streamingMessageId = null
      chat.messages = [...chat.messages, { id: 'reply', role: 'ai', content: 'Start with water', timestamp: new Date() }]
      rerender(content())
      await page.locator(`.${theme}`).evaluate((element, markup) => { element.innerHTML = markup }, container.innerHTML)
      expect(await page.locator('[data-astra-pending]').count()).toBe(0)
      await endEntrances(page)
      const reply = await page.locator('[data-bubble-role="ai"]').boundingBox()
      expect(reply).not.toBeNull()
      expect(reply!.x).toBeCloseTo(position!.x, 1)
      expect(reply!.y).toBeCloseTo(position!.y, 1)
    } finally { await page.close() }
  })
})
