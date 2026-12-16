import React from 'react'
import { StyleSheet, TextInput, type ViewStyle } from 'react-native'
import Yoga from 'yoga-layout'
import { createChatThreadScroll } from '@orbit/shared/hooks'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expect, it, vi } from 'vitest'
import { AstraConversation } from '@/components/chat/conversation'
import { Composer } from '@/components/shell/composer'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __getFocusedInputSelection, __setWindowDimensions } from '@/test-mocks/react-native'

vi.mock('@/lib/conversation-history', () => ({ conversationHistory: { latest: vi.fn(() => Promise.resolve(false)) } }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/message-bubble', () => ({ MessageBubble: () => null }))
vi.mock('@/components/goals/goal-detail-drawer', () => ({ GoalDetailDrawer: () => null }))

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
type ChatController = Parameters<typeof AstraConversation>[0]['chat']
const prompt = ptBR.habits.detail.askAstraSeedDefault.replace('{title}', 'Ler 10 minutos')

it('places the caret after the prefilled prompt only on conversation entry', async () => {
  const chat = createChat(false)
  let tree!: GeometryTree
  await renderer.act(() => { tree = renderer.create(<AstraConversation chat={chat} />) as GeometryTree })
  try {
    expect(__getFocusedInputSelection()).toEqual({ start: prompt.length, end: prompt.length })
    const selection = __getFocusedInputSelection()!
    const edited = `${prompt.slice(0, 3)}!${prompt.slice(3)}`
    selection.start = 4
    selection.end = 4
    await renderer.act(() => tree.update(<AstraConversation chat={{ ...chat, composerProps: { ...chat.composerProps, value: edited } }} />))
    expect(__getFocusedInputSelection()).toEqual({ start: 4, end: 4 })
  } finally { await renderer.act(() => tree.unmount()) }
})

function createChat(withMessages: boolean): ChatController {
  return {
    threadScroll: createChatThreadScroll(), flatListRef: { current: null },
    messages: withMessages ? [{ id: 'previous', role: 'user', content: prompt, timestamp: new Date(0) }] : [],
    activeSteps: [], canShowFollowUps: false, isTyping: false, streamingMessageId: null,
    showSuggestions: !withMessages, sendMessage: vi.fn(), scrollToBottom: vi.fn(),
    composerProps: {
      state: 'idle', value: prompt, suggestions: [], words: ptBR.shell.composer,
      onChangeValue: vi.fn(), onSend: vi.fn(), onAttachFile: vi.fn(),
      attachWords: { ...ptBR.shell.composer.attach, remove: (name: string) => name },
    },
  } as unknown as ChatController
}

it.each([360, 412, 1200, 1600].flatMap(width => [false, true].map(withMessages => ({ width, withMessages }))))(
  'contains the prefilled input in the conversation at $width with messages $withMessages', async ({ width, withMessages }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    let tree!: GeometryTree
    await renderer.act(() => { tree = renderer.create(<AstraConversation chat={createChat(withMessages)} />) as GeometryTree })
    try {
      for (const lines of [2, 5, 8, 1]) {
        const input = tree.root.findAll(node => node.type === TextInput)[0]!
        const reportSize = input.props.onContentSizeChange as (event: { nativeEvent: { target: number; contentSize: { width: number; height: number } } }) => void
        await renderer.act(() => reportSize({
          nativeEvent: { target: 1, contentSize: { width: width - 136, height: lines * 24 + 24 } },
        }))
        const geometry = measureSafeArea(tree.toJSON(), host => {
          if (host.props.testID === 'composer-field') return 'field'
          if (host.type === 'TextInput') return 'input'
          if (host.props.testID === 'composer-send-accent') return 'send'
        }, { width, height: 915 })
        const field = geometry.get('field')!
        const text = geometry.get('input')!
        const send = geometry.get('send')!
        expect(text.bottom - text.top).toBe(Math.min(lines, 5) * 24 + 24)
        expect(text.top).toBeGreaterThanOrEqual(field.top + 4)
        expect(text.bottom).toBe(field.bottom - 8)
        expect(send.bottom).toBe(text.bottom)
        expect(field.bottom - field.top).toBe(text.bottom - text.top + 16)
      }
    } finally { await renderer.act(() => tree.unmount()) }
  },
)

type Host = Parameters<typeof measureProfileRow>[0]

// WHY: Yoga on a device keeps the computed basis of a mounted node when a style gives it a new numeric one. https://github.com/react/yoga/issues/2019
function keepBasis(host: Host, basis: number): Host {
  const style = host.props.testID === 'composer-leading-controls' ? StyleSheet.flatten(host.props.style as ViewStyle) : null
  return {
    ...host,
    props: typeof style?.flexBasis === 'number' ? { ...host.props, style: { ...style, flexBasis: basis } } : host.props,
    children: host.children?.map(child => typeof child === 'string' ? child : keepBasis(child, basis)) ?? null,
  }
}

it.each([320, 412].flatMap(width => [en, ptBR].map(messages => ({ width, messages }))))(
  'keeps each voice state on one row at $width after the idle composer', async ({ width, messages }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    const composer = (state: 'idle' | 'recording' | 'transcribing') => <Composer {...{ state, value: '', suggestions: [],
      words: messages.shell.composer, voiceWords: messages.shell.composer.voice, onVoice: vi.fn(), onChangeValue: vi.fn(), onSend: vi.fn(),
      onAttachFile: vi.fn(), attachWords: { ...messages.shell.composer.attach, remove: (name: string) => name },
      onOpenConversation: vi.fn(), conversationLabel: messages.todayAstra.openConversation } as React.ComponentProps<typeof Composer>} />
    let tree!: GeometryTree
    await renderer.act(() => { tree = renderer.create(composer('idle')) as GeometryTree })
    const measure = (host: Host) => {
      const { boxes } = measureProfileRow(host, width, 1, undefined, Yoga.ERRATA_ALL)
      return (testID: string) => boxes.find(box => box.testID === testID)!
    }
    try {
      const idleBasis = measure(tree.toJSON())('composer-leading-controls').width
      for (const state of ['recording', 'transcribing'] as const) {
        await renderer.act(() => tree.update(composer(state)))
        const box = measure(keepBasis(tree.toJSON(), idleBasis))
        const [field, leading, trailing] = [box('composer-field'), box('composer-leading-controls'), box('composer-trailing-controls')]
        const evidence = JSON.stringify({ state, field, leading, trailing })
        expect(trailing.top, evidence).toBe(leading.top)
        expect(leading.left, evidence).toBeGreaterThanOrEqual(field.left)
        expect(leading.right, evidence).toBeLessThanOrEqual(trailing.left)
        expect(trailing.right, evidence).toBeLessThanOrEqual(field.right)
        expect(field.height, evidence).toBeLessThanOrEqual(80)
      }
    } finally {
      await renderer.act(() => tree.unmount())
      __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 })
    }
  },
)
