import { makeAstraPlan } from '@orbit/shared/test-support/astra-plan-fixtures'
import { appStyleSource } from '@/__tests__/support/app-style-source'
import { useChatStore } from '@/stores/chat-store'
import { chatMessageSchema } from '@orbit/shared/types/chat'
import { motionLayerTiming } from '@orbit/shared/theme'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import { createRef } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { makeProactiveBlockItem, proactiveBlockCases, chatBlockLayoutCases, makeChatBlockLayoutMessage, chatPartsLayoutCases, makeChatPartsLayoutMessage } from '@orbit/shared/test-support/chat-block-layout'
import { MessageBubble } from '@/components/chat/message-bubble'
import { AstraConversation } from '@/components/chat/conversation'
import { settleAnimations } from '@/e2e/layout/settle-animations'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-habits', () => ({
  useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }),
  useHabits: () => ({ data: { habitsById: new Map() } }), useLogHabit: () => ({ mutate: vi.fn() }),
  useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }),
  useHabits: () => ({ data: { habitsById: new Map() } }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: vi.fn() }) }
})

vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})
vi.mock('@/hooks/use-notifications', () => ({ useMarkNotificationRead: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { hasProAccess: true, uses24HourClock: false } }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value, displayClock: (value: string) => value }) }))
vi.mock('@/hooks/use-resolve-clarification', () => ({ useResolveClarification: () => ({ mutateAsync: vi.fn(), isPending: false }) }))

type SpacedBlock = { left: number; right: number; top: number; bottom: number; band: boolean; words: { left: number } | null }
type SpacedGeometry = { blocks: SpacedBlock[]; next: { top: number }; turn: { left: number; right: number }; previousProse: { left: number }; composer: { right: number } }

function expectBlocksSpaced(geometry: SpacedGeometry) {
  for (const [index, block] of geometry.blocks.entries()) {
    const previous = geometry.blocks[index - 1]
    expect.soft(geometry.next.top - block.bottom).toBeGreaterThanOrEqual(14)
    if (block.band) {
      expect.soft(block.left).toBeLessThanOrEqual(geometry.turn.left)
      expect.soft(block.right).toBeGreaterThanOrEqual(geometry.turn.right - 0.5)
      expect.soft(block.words!.left).toBeCloseTo(geometry.previousProse.left, 1)
    } else {
      expect.soft(block.left).toBeGreaterThanOrEqual(geometry.previousProse.left - 1)
      expect.soft(block.right).toBeLessThanOrEqual(geometry.composer.right + 1)
    }
    if (!previous) continue
    expect.soft(block.top - previous.bottom).toBeGreaterThanOrEqual(0)
    expect.soft(block.top - previous.bottom).toBeLessThanOrEqual(block.band || previous.band ? 32 : 24)
  }
}

type ChatController = Parameters<typeof AstraConversation>[0]['chat']
const cases = [390, 412, 480, 600, 840, 1100, 1280, 1352].flatMap(width => ['en', 'pt-BR'].flatMap(locale =>
  chatBlockLayoutCases.flatMap(scenario => [true, false].map(prose => ({ width, locale, scenario, prose, kind: scenario.kind })))))

describe('Astra block layout in Chromium', () => {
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

  it.each([412, 1352].flatMap(width => ['en', 'pt-BR'].map(locale => ({ width, locale }))))('keeps the live plan in the reply column without moving earlier content at $width in $locale', async ({ width, locale }) => {
    const plan = makeAstraPlan(locale)
    const reply = makeHeldHabitMessage({ id: 'planned', content: 'Checking your routine.', pendingOperations: [], plan, toolSteps: [{ domain: 'habits', access: 'read' }] })
    const person = makeHeldHabitMessage({ id: 'request', role: 'user', content: 'Check my routine', pendingOperations: [] })
    const chat = {
      threadScroll: createChatThreadScroll(), chatContainerRef: createRef<HTMLDivElement>(), messages: [person, reply],
      activeSteps: [{ domain: 'habits', access: 'read' }], showSuggestions: false, isTyping: false, streamingMessageId: reply.id, canShowFollowUps: false,
      confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(),
      scrollToBottom: vi.fn(), composerProps: { state: 'idle', value: '', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions: [],
        words: { placeholder: en.shell.composer.placeholder, send: en.shell.composer.send, clear: en.shell.composer.clear, actions: en.shell.composer.actions, suggestionsLabel: en.shell.composer.suggestionsLabel },
      },
    } as unknown as ChatController
    const surface = () => <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : pt}><div style={{ height: 915, width: width >= 1024 ? 740 : width }}><AstraConversation chat={chat} /></div></NextIntlClientProvider>
    const { container, rerender } = render(surface())
    expect(container.querySelectorAll('[data-astra-plan]')).toHaveLength(1)
    expect(container.querySelector('[data-thinking-trace]')).toBeNull()
    expect(container.querySelector('[data-astra-pending]')).toBeNull()
    const planNode = container.querySelector('[data-astra-plan]')
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
    try {
      await page.setContent(`<style>${stylesheet}</style><main>${container.innerHTML}</main>`)
      await loadAppFonts(page)
      const before = await page.locator('article').first().boundingBox()
      const bounds = await page.locator('[data-astra-plan]').boundingBox()
      const replyBounds = await page.locator('article').last().boundingBox()
      expect(bounds!.x).toBeCloseTo(replyBounds!.x, 1)
      expect(bounds!.width).toBeCloseTo(replyBounds!.width, 1)
      expect(await page.getByRole('progressbar').locator('i').evaluate(element => parseFloat(getComputedStyle(element).transitionDuration))).toBeLessThanOrEqual(0.00001)
      for (const status of ['running', 'done']) {
        chat.messages = [person, { ...reply, plan: { ...plan, steps: plan.steps.map(step => ({ ...step, status })) } }]
        if (status === 'done') { chat.streamingMessageId = null; chat.activeSteps = [] }
        rerender(surface())
        expect(container.querySelector('[data-astra-plan]')).toBe(planNode)
        expect(container.querySelector('[data-thinking-trace]')).toBeNull()
        await page.locator('main').evaluate((element, markup) => { element.innerHTML = markup }, container.innerHTML)
        expect(await page.locator('article').first().boundingBox()).toEqual(before)
        const updated = await page.locator('[data-astra-plan]').boundingBox()
        expect(updated!.y).toBeCloseTo(bounds!.y, 1)
        expect(updated!.width).toBeCloseTo(bounds!.width, 1)
        expect(await page.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(status === 'done' ? '2' : '0')
      }
    } finally { await page.close() }
  })

  it.each([320, 412, 1352])('shows the live words and retains the scroll offset on final delivery at %s', async width => {
    const message = makeChatPartsLayoutMessage()
    const live = { ...message, parts: undefined }
    const surface = (streaming: boolean) => <NextIntlClientProvider locale="en" messages={en}>
      <div data-thread style={{ height: 400, overflowY: 'auto', padding: 16 }}>
        <div style={{ height: 800 }} /><div data-turn><MessageBubble message={streaming ? live : message} isStreaming={streaming} /></div><div style={{ height: 800 }} />
      </div>
    </NextIntlClientProvider>
    const { container, rerender } = render(surface(true))
    expect(container.querySelector('[data-bubble-role="ai"]')).toHaveTextContent('Here is what is left today. And your week so far:')
    expect(container.querySelectorAll('[data-conversation-block]:not([data-conversation-block] [data-conversation-block])')).toHaveLength(0)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.locator('[data-thread]').evaluate(element => { element.scrollTop = 780 })
      rerender(surface(false))
      await page.locator('[data-turn]').evaluate((element, markup) => { element.innerHTML = markup }, container.querySelector('[data-turn]')!.innerHTML)
      expect(await page.locator('[data-thread]').evaluate(element => element.scrollTop)).toBe(780)
      expect(await page.locator('[data-conversation-block]:not([data-conversation-block] [data-conversation-block])').count()).toBe(2)
      expect(await page.locator('[data-turn]').evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0)
    } finally { await page.close() }
  })

  it.each([412, 1352])('aligns every reply block with the reply words and names each turn at %s', async width => {
    const scenario = chatBlockLayoutCases[0]!
    const messages = [
      makeHeldHabitMessage({ id: 'first', content: 'First paragraph.\n\nSecond paragraph.', pendingOperations: [] }),
      makeChatBlockLayoutMessage(scenario, false),
      makeHeldHabitMessage({ id: 'person', role: 'user', content: 'My reply.', pendingOperations: [] }),
      makeChatBlockLayoutMessage(scenario, false, 'next-turn'),
      makeHeldHabitMessage({ id: 'continuation', content: 'Another reply.', pendingOperations: [] }),
    ]
    const chat = {
      threadScroll: createChatThreadScroll(), chatContainerRef: createRef<HTMLDivElement>(), messages,
      activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
      confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(),
      scrollToBottom: vi.fn(), composerProps: { state: 'idle', value: '', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions: [],
        words: { placeholder: en.shell.composer.placeholder, send: en.shell.composer.send,
          clear: en.shell.composer.clear, actions: en.shell.composer.actions, suggestionsLabel: en.shell.composer.suggestionsLabel },
      },
    } as unknown as ChatController
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}>
      <div style={{ height: 915, width: width >= 1024 ? 740 : width }}><AstraConversation chat={chat} /></div>
    </NextIntlClientProvider>)
    const turns = [...container.querySelectorAll('article')]
    expect(container.querySelectorAll('[data-astra-avatar]')).toHaveLength(0)
    expect(turns.map(turn => turn.querySelectorAll('[data-conversation-block]:not([data-conversation-block] [data-conversation-block])').length)).toEqual([0, 2, 0, 2, 0])
    expect(turns.map(turn => container.querySelector(`#${CSS.escape(turn.getAttribute('aria-labelledby')!)}`)?.textContent))
      .toEqual(['Orbit', 'Orbit', 'You', 'Orbit', 'Orbit'])
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark">${container.innerHTML}</div>`)
      await loadAppFonts(page)
      const geometry = await page.getByRole('article').evaluateAll(turns => turns.map(turn => {
        const rect = (element: Element) => {
          const bounds = element.getBoundingClientRect()
          return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, width: bounds.width, height: bounds.height }
        }
        const content = turn.querySelector('[data-bubble-role], [data-conversation-block]:not([data-conversation-block] [data-conversation-block])')!
        const visual = (block: Element) => getComputedStyle(block).display === 'contents' ? block.firstElementChild! : block
        return { turn: rect(turn), content: rect(content),
          blocks: [...turn.querySelectorAll('[data-conversation-block]:not([data-conversation-block] [data-conversation-block])')].map(block => {
            const shown = visual(block)
            return { ...rect(shown), band: shown.getAttribute('data-scene') === 'band', words: shown.firstElementChild ? rect(shown.firstElementChild) : null }
          }) }
      }))
      const thread = await page.locator('.cv-thread').evaluate(element => {
        const bounds = element.getBoundingClientRect()
        const token = document.createElement('i')
        token.style.width = 'var(--screen-margin)'
        element.append(token)
        const margin = token.getBoundingClientRect().width
        token.remove()
        return { left: bounds.left, gap: parseFloat(getComputedStyle(element).rowGap), padding: parseFloat(getComputedStyle(element).paddingLeft), margin }
      })
      for (const index of [0, 1, 3, 4]) {
        const reply = geometry[index]!
        expect(reply.turn.left).toBeCloseTo(thread.left + thread.padding, 1)
        if (reply.content.width === reply.turn.width) expect(reply.content.left).toBeCloseTo(reply.turn.left, 1)
        for (const block of reply.blocks) {
          if (block.band) {
            expect(block.left).toBeLessThanOrEqual(reply.turn.left)
            expect(block.right).toBeGreaterThanOrEqual(reply.turn.right - 0.5)
            expect(block.words!.left).toBeCloseTo(reply.turn.left, 1)
          } else {
            expect(block.left).toBeCloseTo(reply.turn.left, 1)
            expect(block.right).toBeCloseTo(reply.turn.right, 1)
          }
        }
      }
      expect(geometry[2]!.content.right).toBeCloseTo(geometry[2]!.turn.right, 1)
      expect(thread.padding).toBe(thread.margin)
      expect(thread.margin).toBeGreaterThanOrEqual(26)
      for (const [index, turn] of geometry.entries()) {
        const next = geometry[index + 1]
        if (!next) continue
        expect(next.turn.top - turn.turn.bottom).toBeCloseTo(thread.gap, 1)
        for (const block of turn.blocks) expect(next.content.top - block.bottom).toBeGreaterThanOrEqual(thread.gap - 0.5)
      }
    } finally { await page.close() }
  })

  it.each([412, 1352].flatMap(width => ['empty', 'user', 'ai'].map(previous => ({ width, previous }))))(
    'aligns activeSteps with the completed trace at $width after $previous', async ({ width, previous }) => {
      const messages = previous === 'empty' ? [] : [makeHeldHabitMessage({
        id: 'previous', role: previous === 'user' ? 'user' : 'ai', content: 'Previous message.', pendingOperations: [],
      })]
      const steps = [{ domain: 'habits', access: 'read' }]
      const chat = {
        threadScroll: createChatThreadScroll(), chatContainerRef: createRef<HTMLDivElement>(), messages,
        activeSteps: steps, showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
        scrollToBottom: vi.fn(), composerProps: { state: 'idle', value: '', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions: [],
          words: { placeholder: en.shell.composer.placeholder, send: en.shell.composer.send,
            clear: en.shell.composer.clear, actions: en.shell.composer.actions, suggestionsLabel: en.shell.composer.suggestionsLabel },
        },
      } as unknown as ChatController
      const surface = (controller: ChatController) => <NextIntlClientProvider locale="en" messages={en}>
        <div style={{ height: 915, width: width >= 1024 ? 740 : width }}><AstraConversation chat={controller} /></div>
      </NextIntlClientProvider>
      const { container, rerender } = render(surface(chat))
      const runningTraces = container.querySelectorAll('[data-thinking-trace]').length
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
        await loadAppFonts(page)
        const runningLeft = await page.locator('[data-thinking-trace="running"]').evaluate(element => element.getBoundingClientRect().left)
        await act(async () => { rerender(surface({ ...chat, activeSteps: [], messages: [...messages, makeHeldHabitMessage({
          id: 'completed', content: 'Completed reply.', toolSteps: steps, pendingOperations: [],
        })] })) })
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
        await loadAppFonts(page)
        await page.getByRole('article').last().evaluate(settleAnimations)
        const completedLeft = await page.locator('[data-thinking-trace="completed"]').evaluate(element => element.getBoundingClientRect().left)
        const proseLeft = await page.getByRole('article').last().locator('[data-bubble-role="ai"]').evaluate(element => element.getBoundingClientRect().left)
        expect(runningLeft).toBeCloseTo(completedLeft, 1)
        expect(runningLeft).toBeCloseTo(proseLeft, 1)
        expect(runningTraces).toBe(1)
        expect(container.querySelectorAll('[data-thinking-trace]')).toHaveLength(1)
      } finally { await page.close() }
    },
  )

  it.each([320, 412, 1352])('keeps three replies and a sent message natively selectable at %s', async width => {
    const contents = ['First reply.', 'Second **reply** with a [link](https://example.com).', 'Third reply with `code`.', 'My sent message.']
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}>
      {contents.map((content, index) => <MessageBubble key={content} message={makeHeldHabitMessage({
        id: String(index), role: index === 3 ? 'user' : 'ai', content, pendingOperations: [],
      })} />)}
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      const bubbles = page.locator('[data-bubble-role]')
      expect(await bubbles.count()).toBe(4)
      expect(await page.getByRole('button').count()).toBe(0)
      for (const bubble of await bubbles.all()) {
        expect(await bubble.evaluate(element => getComputedStyle(element).userSelect)).toBe('text')
        const selected = await bubble.evaluate(element => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const selection = window.getSelection()!
          selection.removeAllRanges()
          selection.addRange(range)
          return selection.toString()
        })
        expect(selected).toBe(await bubble.innerText())
        expect(selected.length).toBeGreaterThan(0)
      }
    } finally { await page.close() }
  })

  it('settles a newly completed block-only outcome turn at the participant edge', async () => {
    const scenario = chatBlockLayoutCases.find(scenario => scenario.kind === 'outcome')!
    const chat = {
      threadScroll: createChatThreadScroll(), chatContainerRef: createRef<HTMLDivElement>(), messages: [],
      activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
      composerProps: { state: 'idle', value: '', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions: [],
        words: { placeholder: pt.shell.composer.placeholder, send: pt.shell.composer.send,
          clear: pt.shell.composer.clear, actions: pt.shell.composer.actions, suggestionsLabel: pt.shell.composer.suggestionsLabel },
      },
    } as unknown as ChatController
    const surface = (controller: ChatController) => <NextIntlClientProvider locale="pt-BR" messages={pt}>
      <div style={{ height: 915, width: 740 }}><AstraConversation chat={controller} /></div>
    </NextIntlClientProvider>
    const { container, rerender } = render(surface(chat))
    rerender(surface({ ...chat, messages: [makeChatBlockLayoutMessage(scenario, false)] }))
    const page = await browser.newPage({ viewport: { width: 1352, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      const turn = page.getByRole('article')
      const starting = await turn.evaluate(article => {
        const animations = article.getAnimations({ subtree: true })
        for (const animation of animations) animation.currentTime = 0
        return { count: animations.length,
          offset: article.querySelector('[data-conversation-block]:not([data-conversation-block] [data-conversation-block])')!.getBoundingClientRect().top - article.getBoundingClientRect().top }
      })
      expect(starting.count).toBe(0)
      expect(starting.offset).toBeGreaterThanOrEqual(0)
      expect(starting.offset).toBeLessThanOrEqual(motionLayerTiming.conversationShift)
      await waitFor(() => {
        for (const reveal of container.querySelectorAll<HTMLElement>('[data-conversation-reveal]')) {
          expect(reveal.style.transform).toBe('none')
        }
      })
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await page.evaluate(() => document.fonts.ready)
      await turn.evaluate(settleAnimations)
      expect(await turn.evaluate(article =>
        article.querySelector('[data-conversation-block]:not([data-conversation-block] [data-conversation-block])')!.getBoundingClientRect().top - article.getBoundingClientRect().top,
      )).toBeCloseTo(0, 1)
    } finally { await page.close() }
  })

  it.each(cases)('spaces $kind at $width in $locale with prose=$prose', async ({ width, locale, scenario, prose }) => {
    const messages = locale === 'en' ? en : pt
    const chat = {
      threadScroll: createChatThreadScroll(), chatContainerRef: createRef<HTMLDivElement>(),
      messages: [makeHeldHabitMessage({ id: 'previous', content: 'Review the routine.', pendingOperations: [] }), makeChatBlockLayoutMessage(scenario, prose),
        makeHeldHabitMessage({ id: 'person', role: 'user', content: 'no que posso melhorar minha rotina', pendingOperations: [] })],
      activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null, canShowFollowUps: false,
      sendMessage: vi.fn(), confirmAndExecutePendingOperation: vi.fn(), prepareStepUpForBubble: vi.fn(), verifyStepUpForBubble: vi.fn(),
      composerProps: { state: 'idle', value: '', onChangeValue: vi.fn(), onSend: vi.fn(),
        words: { placeholder: messages.shell.composer.placeholder, send: messages.shell.composer.send,
          clear: messages.shell.composer.clear, actions: messages.shell.composer.actions, suggestionsLabel: messages.shell.composer.suggestionsLabel },
        suggestions: [{ id: 'one', label: 'Review', onSelect: vi.fn() }, { id: 'two', label: 'Plan', onSelect: vi.fn() }],
      },
    } as unknown as ChatController
    const { container } = render(<NextIntlClientProvider locale={locale} messages={messages}>
      <div style={{ height: 915, width: width >= 1024 ? 740 : width }}><AstraConversation chat={chat} /></div>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark">${container.innerHTML}</div>`)
      await loadAppFonts(page)
      await page.getByRole('article').last().evaluate(settleAnimations)
      for (const scale of [1, 2]) {
        await page.evaluate(scale => { document.documentElement.style.fontSize = `${16 * scale}px` }, scale)
        const geometry = await page.evaluate(() => {
          const bounds = (element: Element) => {
            const rect = element.getBoundingClientRect()
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width }
          }
          const turns = [...document.querySelectorAll('article')]
          const prose = (turn: Element) => turn.querySelector('[data-bubble-role="ai"]')
          return { previousProse: bounds(prose(turns[0]!)!), currentProse: prose(turns[1]!) ? bounds(prose(turns[1]!)!) : null,
            turn: bounds(turns[1]!), blocks: [...turns[1]!.querySelectorAll('[data-conversation-block]:not([data-conversation-block] [data-conversation-block])')]
              .map(block => getComputedStyle(block).display === 'contents' ? block.firstElementChild! : block)
              .map(shown => ({ ...bounds(shown), band: shown.getAttribute('data-scene') === 'band', words: shown.firstElementChild ? bounds(shown.firstElementChild) : null }))
              .filter(block => block.width > 0),
            composer: bounds(document.querySelector('[data-composer-input-row]')!),
            chips: document.querySelector('[data-composer-root] fieldset') !== null,
            prose: [...turns[1]!.querySelectorAll('[data-bubble-role="ai"]')].map(bounds),
            next: bounds(turns[2]!.querySelector('[data-bubble-role="user"]')!),
            contentBottom: Math.max(...[...turns[1]!.querySelectorAll('[data-conversation-block], [data-conversation-block] *')]
              .map(element => element.getBoundingClientRect()).filter(rect => rect.width > 1 && rect.height > 1).map(rect => rect.bottom)),
          }
        })
        const { currentProse } = geometry
        expect(geometry.blocks).toHaveLength(scenario.count)
        expect.soft(geometry.next.top - geometry.contentBottom).toBeGreaterThanOrEqual(14)
        expect.soft(geometry.turn.top - geometry.previousProse.bottom).toBeGreaterThanOrEqual(14)
        expect.soft(geometry.turn.top - geometry.previousProse.bottom).toBeLessThanOrEqual(24)
        if (currentProse) expect.soft(geometry.blocks[0]!.top - currentProse.bottom).toBeGreaterThanOrEqual(12)
        expectBlocksSpaced(geometry)
        if (prose && width === 1352) expect(geometry.prose[0]!.width).toBeLessThanOrEqual(geometry.blocks[0]!.width)
      }
    } finally { await page.close() }
  })
})


it.each(chatPartsLayoutCases)('renders $kind parts in server order on web', scenario => {
  const message = makeChatPartsLayoutMessage(scenario)
  const { container } = render(<NextIntlClientProvider locale="en" messages={en}><MessageBubble message={message} /></NextIntlClientProvider>)
  const parts = [...container.querySelectorAll('[data-bubble-role], [data-conversation-block]:not([data-conversation-block] [data-conversation-block])')]
    .sort((first, second) => first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
  expect(parts.map(part => part.hasAttribute('data-bubble-role') ? 'text'
    : part.textContent.includes(en.chat.habitList.title) ? 'habitList' : 'metrics')).toEqual(scenario.order)
  const prose = parts.filter(part => part.hasAttribute('data-bubble-role')).map(part => part.textContent.replace(/\s+/g, ' ').trim())
  expect(prose).toEqual(scenario.kind === 'all skipped'
    ? ['Here is what is left today. And your week so far:']
    : ['Here is what is left today.', 'And your week so far:'])
  cleanup()
})

vi.mock('@/hooks/use-goals', () => ({ useGoals: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-recap', () => ({ useProgressRecap: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-gamification', () => ({ useStreakFreeze: () => ({ streakInfo: null, streakQuery: { isPending: false, isError: false, isRefetchError: false } }) }))
vi.mock('@/hooks/use-calendars', () => ({ useCalendars: () => ({ data: [] }) }))
vi.mock('@/hooks/use-calendar-events', () => ({ useCalendarEvents: () => ({ isPending: false, isError: false, isRefetchError: false }) }))

it.each(proactiveBlockCases.flatMap(scenario => ['en', 'pt-BR'].map(locale => ({ ...scenario, locale }))))(
  'renders the proactive $trigger block once in $locale without legacy prose', scenario => {
    const item = makeProactiveBlockItem(scenario)
    useChatStore.setState({ messages: [], proactiveOutcomes: {}, isTyping: false })
    useChatStore.getState().openProactiveItem(item)
    const message = chatMessageSchema.parse(useChatStore.getState().messages[0])
    const { container } = render(<NextIntlClientProvider locale={scenario.locale} messages={scenario.locale === 'en' ? en : pt}>
      <MessageBubble message={message} />
    </NextIntlClientProvider>)
    expect(container.querySelectorAll('[data-conversation-block]:not([data-conversation-block] [data-conversation-block])')).toHaveLength(1)
    expect(container.textContent).not.toContain(item.text)
    expect(container.querySelector('[data-bubble-role="ai"]')).toBeNull()
  },
)
