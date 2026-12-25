import { createRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { AstraConversation } from '@/components/chat/conversation'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/chat/message-bubble', () => ({
  MessageBubble: ({ message }: { message: { content: string } }) => <p>{message.content}</p>,
}))

let firstAttempt: Promise<void>

function reconnectedLibrary() {
  let markStarted!: () => void
  const started = new Promise<void>(resolve => { markStarted = resolve })
  let finishImport!: () => void
  const pendingImport = new Promise<void>(resolve => { finishImport = resolve })
  let markReady!: () => void
  const ready = new Promise<void>(resolve => { markReady = resolve })
  vi.doMock('@/components/chat/prompt-library', async () => {
    markStarted()
    await pendingImport
    const library = await vi.importActual('@/components/chat/prompt-library')
    markReady()
    return library
  })
  return { started, ready, finishImport }
}

beforeEach(() => {
  let markStarted!: () => void
  firstAttempt = new Promise<void>(resolve => { markStarted = resolve })
  vi.doMock('@/components/chat/prompt-library', () => {
    markStarted()
    throw new Error('Library chunk connection interrupted')
  })
  useUIStore.getState().setAstraConversationOpen(true)
})

afterEach(() => {
  cleanup()
  vi.doUnmock('@/components/chat/prompt-library')
  useUIStore.getState().setAstraConversationOpen(false)
})

function conversation(locale: 'en' | 'pt-BR' = 'en') {
  const chat = {
    threadScroll: createChatThreadScroll(), scrollToBottom: vi.fn(), chatContainerRef: createRef<HTMLDivElement>(),
    messages: [{ id: 'retained-turn', role: 'user', content: 'Keep this conversation', timestamp: new Date() }],
    activeSteps: [], isTyping: false, streamingMessageId: null, showSuggestions: false,
    canShowFollowUps: false, isOnline: true, hasProAccess: true, hasGoogleConnection: true, sendMessage: vi.fn(),
    composerProps: {
      state: 'idle', value: 'My unfinished draft', onChangeValue: vi.fn(), onSend: vi.fn(), suggestions: [],
      words: { placeholder: 'Ask Astra', send: 'Send', paste: 'Paste', nothingToPaste: 'Nothing to paste', clear: 'Clear message', inputLabel: 'Message', actions: 'Attach', suggestionsLabel: 'Suggestions' },
    },
  } as unknown as Parameters<typeof AstraConversation>[0]['chat']
  return render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}><AstraConversation chat={chat} /></NextIntlClientProvider>)
}

it('contains a rejected import inside the library and keeps the thread, Back and close usable', async () => {
  conversation()
  const thread = screen.getByRole('feed', { name: 'Orbit' })
  const composer = screen.getByRole('textbox', { name: 'Message' })
  const trigger = screen.getByRole('button', { name: /^options$/i })
  await openIdeas()
  await firstAttempt
  const failure = await screen.findByRole('alert')
  const library = screen.getByRole('dialog', { name: 'Ideas' })
  await waitFor(() => expect(library).toHaveFocus())
  expect(failure).toHaveTextContent(en.chat.templates.loadError)
  expect(within(failure).getByRole('button', { name: en.common.retry })).toBeEnabled()
  expect(thread).toBeInTheDocument()
  expect(thread).toHaveTextContent('Keep this conversation')
  expect(composer).toHaveValue('My unfinished draft')
  fireEvent.click(within(library as HTMLElement).getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(trigger).toHaveFocus())
  expect(screen.getByRole('feed', { name: 'Orbit' })).toBe(thread)
  expect(screen.getByRole('textbox', { name: 'Message' })).toBe(composer)
  expect(useUIStore.getState().astraConversationOpen).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Close conversation' }))
  expect(useUIStore.getState().astraConversationOpen).toBe(false)
})

it('imports again after reconnecting and renders the library on the second open', async () => {
  conversation()
  const thread = screen.getByRole('feed', { name: 'Orbit' })
  const trigger = screen.getByRole('button', { name: /^options$/i })
  await openIdeas()
  await firstAttempt
  await screen.findByRole('alert')
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Ideas' })).toHaveFocus())
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(trigger).toHaveFocus())
  const { started, ready, finishImport } = reconnectedLibrary()
  await openIdeas()
  await started
  expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled()
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Ideas' })).toHaveFocus())
  await act(async () => { finishImport() })
  await waitForLazyContent(ready)
  expect(await screen.findByRole('button', { name: 'Plan my morning' })).toBeEnabled()
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'Ideas' })).toHaveFocus())
  expect(screen.queryByRole('alert')).toBeNull()
  expect(thread).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(trigger).toHaveFocus())
  expect(screen.getByRole('feed', { name: 'Orbit' })).toBe(thread)
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('My unfinished draft')
})

it.each(['en', 'pt-BR'] as const)('keeps Back available through a retry and loads the ideas in %s', async locale => {
  const messages = locale === 'en' ? en : ptBR
  conversation(locale)
  await openIdeas()
  await firstAttempt
  const failure = await screen.findByRole('alert')
  expect(failure).toHaveTextContent(messages.chat.templates.loadError)
  expect(screen.getByRole('dialog', { name: messages.chat.templates.title })).toBeInTheDocument()
  const { started, ready, finishImport } = reconnectedLibrary()
  fireEvent.click(within(failure).getByRole('button', { name: messages.common.retry }))
  await started
  expect(screen.getByRole('button', { name: messages.common.close })).toBeEnabled()
  await act(async () => { finishImport() })
  await waitForLazyContent(ready)
  expect(await screen.findByRole('button', { name: messages.chat.templates.searchQuestion })).toBeEnabled()
  expect(screen.queryByRole('alert')).toBeNull()
  await waitFor(() => expect(screen.getByRole('dialog', { name: messages.chat.templates.title })).toBeInTheDocument())
})

async function openOptions() {
  fireEvent.pointerDown(screen.getAllByRole('button', { name: /^(options|opções|common\.options)$/i })[0]!, { button: 0, ctrlKey: false })
  await waitForLazyContent()
}
async function openIdeas() {
  await openOptions()
  fireEvent.click(await screen.findByRole('menuitem', { name: /browse ideas|ver ideias|chat\.templates\.browse/i }))
}
