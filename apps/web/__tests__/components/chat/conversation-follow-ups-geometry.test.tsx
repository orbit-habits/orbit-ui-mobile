import { createChatThreadScroll } from '@orbit/shared/hooks'
import { appStyleSource } from '@/__tests__/support/app-style-source'
import { createRef } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { buildChatFinalMessageFields } from '@orbit/shared/chat'
import { ORBIT_SMALL_FACE_BOX_RATIO } from '@orbit/shared/contracts/brand'
import { chatResponseSchema } from '@orbit/shared/types/chat'
import { AstraConversation } from '@/components/chat/conversation'
import { useChatStore } from '@/stores/chat-store'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/shell/composer', () => ({ Composer: () => null }))

const questions = [
  'Planejar amanhã',
  'Revisar hábitos',
]
const finalResponse = chatResponseSchema.parse({
  aiMessage: 'Podemos revisar a sua rotina.', actions: [], followUps: questions,
})
type ChatController = Parameters<typeof AstraConversation>[0]['chat']

function createChat(withTrace = false): ChatController {
  return {
    threadScroll: createChatThreadScroll(), scrollToBottom: vi.fn(), chatContainerRef: createRef<HTMLDivElement>(),
    messages: [{ id: 'answer', role: 'ai', timestamp: new Date(),
      ...buildChatFinalMessageFields(finalResponse, withTrace ? [{ domain: 'habits', access: 'read' }] : []) }],
    activeSteps: [], showSuggestions: false, isTyping: false, streamingMessageId: null,
    canShowFollowUps: true, sendMessage: vi.fn(), composerProps: { suggestions: [] },
  } as unknown as ChatController
}

const cases = [320, 412, 1100, 1352].flatMap(width => [1, 2].flatMap(textScale =>
  [false, true].map(withTrace => ({ width, textScale, withTrace }))))

describe('Follow-up conversation geometry in Chromium', () => {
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

  it.each([412, 1352])('keeps each control of the header at least 44 px and inside the header at %ipx', async (width) => {
    const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={pt}>
      <main style={{ width: Math.min(width, 740) }}><AstraConversation chat={createChat()} /></main>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const header = page.locator('header').first()
      const headerBox = (await header.boundingBox())!
      const controls = await header.getByRole('button').all()
      expect(controls.length).toBeGreaterThan(0)
      const backBox = (await header.getByRole('button', { name: pt.common.closeConversation }).boundingBox())!
      expect(backBox.x - headerBox.x).toBeGreaterThanOrEqual(0)
      for (const control of controls) {
        const box = (await control.boundingBox())!
        expect(box.width).toBeGreaterThanOrEqual(44)
        expect(box.height).toBeGreaterThanOrEqual(44)
        expect(box.x + box.width).toBeLessThanOrEqual(headerBox.x + headerBox.width)
      }
    } finally { await page.close() }
  })

  it.each(cases)('shows label-hugging chips at $width with text scale $textScale and trace $withTrace', async ({ width, textScale, withTrace }) => {
    const chat = createChat(withTrace)
    const { container } = render(<NextIntlClientProvider locale="pt-BR" messages={pt}>
      <div style={{ width: width >= 1024 ? 380 : width }}><AstraConversation chat={chat} /></div>
    </NextIntlClientProvider>)
    const chips = screen.getByRole('group', { name: pt.chat.followUps.label })
    expect(chips.textContent).not.toContain(pt.nav.astra)
    expect(chips.querySelectorAll('button')).toHaveLength(2)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark">${container.innerHTML}</div>`)
      await loadAppFonts(page)
      await page.evaluate(scale => { for (const button of document.querySelectorAll<HTMLElement>('fieldset button')) { const style = getComputedStyle(button); button.style.fontSize = `${parseFloat(style.fontSize) * scale}px`; button.style.lineHeight = `${parseFloat(style.lineHeight) * scale}px` } }, textScale)
      const geometry = await page.getByRole('group', { name: pt.chat.followUps.label }).evaluate(group => {
        const message = document.querySelector('[data-bubble-role="ai"]')!
        const groupBounds = group.getBoundingClientRect()
        const rows = [...group.querySelectorAll('button')].map(row => {
          const text = row
          const bounds = row.getBoundingClientRect()
          const style = getComputedStyle(row)
          return { left: bounds.left, width: bounds.width, height: bounds.height, title: row.getAttribute('title'),
            scrollWidth: text.scrollWidth, clientWidth: text.clientWidth, scrollHeight: text.scrollHeight, clientHeight: text.clientHeight,
            overflow: getComputedStyle(text).textOverflow, whiteSpace: getComputedStyle(text).whiteSpace,
            fontSize: parseFloat(getComputedStyle(text).fontSize), radius: style.borderRadius,
            paddingBlock: style.paddingBlockStart, paddingInline: style.paddingInlineStart, textAlign: style.textAlign }
        })
        const trace = document.querySelector('[data-thinking-trace] button[aria-expanded]')
        return { rows, messageLeft: message.getBoundingClientRect().left,
          groupWidth: group.getBoundingClientRect().width, labelGap: groupBounds.top - message.getBoundingClientRect().bottom,
          traceLeft: trace?.getBoundingClientRect().left }
      })
      expect(geometry.rows).toHaveLength(2)
      for (const row of geometry.rows) {
        expect.soft(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
        expect.soft(row.scrollHeight).toBeLessThanOrEqual(row.clientHeight)
        expect.soft(row.overflow).not.toBe('ellipsis')
        expect.soft(row.whiteSpace).toBe('normal')
        expect.soft(row.left).toBeGreaterThanOrEqual(geometry.messageLeft)
        expect.soft(row.width).toBeLessThanOrEqual(geometry.groupWidth)
        expect.soft(row.height).toBeGreaterThanOrEqual(44)
        expect(row.fontSize).toBe(15 * textScale)
      }
      expect.soft(geometry.labelGap).toBeGreaterThanOrEqual(14)
      if (withTrace) expect.soft(Math.abs(geometry.traceLeft! - geometry.messageLeft)).toBeLessThanOrEqual(1)
    } finally { await page.close() }
    fireEvent.click(screen.getByRole('button', { name: questions[0] }))
    fireEvent.click(screen.getByRole('button', { name: questions[0] }))
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith(questions[0], 'followUp')
  })
})
