import { createChatThreadScroll } from '@orbit/shared/hooks'
import React from 'react'
import { StyleSheet, View, type ViewStyle } from 'react-native'
import { __setWindowDimensions } from '../../../test-mocks/react-native'
import { afterEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { Composer } from '@/components/shell/composer'
import { ShellComposerMargin } from '@/components/shell/shell-composer-margin'
import { Shell412 } from '@/components/shell/shell-412'
import { ChatEmptyState } from '@/components/chat/chat-empty-state'
import { AstraConversation } from '@/components/chat/conversation'
import { useUIStore } from '@/stores/ui-store'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'

const safeArea = vi.hoisted(() => ({ top: 24, bottom: 16, left: 0, right: 0 }))
vi.mock('@/lib/conversation-history', () => ({ conversationHistory: { latest: vi.fn(() => Promise.resolve(false)) } }))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ ...safeArea }) }))
vi.mock('@/hooks/use-habit-queries', () => ({}))
vi.mock('@/hooks/use-habit-logging', () => ({}))
vi.mock('expo-clipboard', () => ({ }))
await vi.hoisted(async () => {
  const { createRequire, Module } = await import('node:module')
  const load = createRequire(import.meta.url)
  const nativePath = load.resolve('react-native')
  const nativeModule = new Module(nativePath)
  nativeModule.exports = await import('react-native')
  load.cache[nativePath] = nativeModule
  const svgPath = load.resolve('react-native-svg')
  const svgModule = new Module(svgPath)
  svgModule.exports = await import('react-native-svg')
  load.cache[svgPath] = svgModule
})
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))


const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
type ChatController = Parameters<typeof AstraConversation>[0]['chat']
const chat = {
  threadScroll: createChatThreadScroll(), flatListRef: { current: null }, messages: [], activeSteps: [], canShowFollowUps: false,
  isTyping: false, streamingMessageId: null, showSuggestions: true,
  sendMessage: vi.fn(), scrollToBottom: vi.fn(), composerProps: { state: 'idle', value: '', suggestions: [], words: en.shell.composer, onChangeValue: vi.fn(), onSend: vi.fn() },
} as unknown as ChatController

afterEach(() => { useUIStore.getState().setAstraConversationOpen(false) })

it.each([0, 24, 48].flatMap((top) => [true, false].map((safeAreaTop) => ({ top, safeAreaTop }))))(
  'starts the real conversation header at $top with shell safeAreaTop=$safeAreaTop', async ({ top, safeAreaTop }) => {
    safeArea.top = top
    useUIStore.getState().setAstraConversationOpen(true)
    let tree!: GeometryTree
    await renderer.act(() => {
      tree = renderer.create(<Shell412 safeAreaTop={safeAreaTop}
        tabBar={<View style={{ height: 48 }} />} conversationOpen={useUIStore.getState().astraConversationOpen}
        conversation={<AstraConversation chat={chat} />} conversationLabel="chat.title" />)
    })
    try {
      expect(tree.root.findAll((node) => node.type === ChatEmptyState)).toHaveLength(1)
      const geometry = measureSafeArea(tree.toJSON(), (host) => {
        if (host.props.testID === 'shell-conversation') return 'layer'
        if (host.props.testID === 'composer-idle') return 'composer'
        if (host.props.accessibilityLabel === 'common.closeConversation') return 'close'
      })
      expect(geometry.get('layer')?.top).toBe(0)
      expect(geometry.get('close')?.top).toBeGreaterThanOrEqual(top)
      expect(geometry.get('close')?.top).toBeLessThan(top + 64)
      expect(geometry.get('composer')?.bottom).toBeLessThanOrEqual(915 - safeArea.bottom)
    } finally { await renderer.act(() => tree.unmount()) }
  },
)

function insetContentKeys(conversationOpen: boolean, navigation: boolean) {
  if (conversationOpen) return ['composer-field', 'conversation-close']
  return navigation ? ['side-content', 'composer-field', 'tab-today-current'] : ['side-action']
}

function expectFullBleed(geometry: ReturnType<typeof measureSafeArea>, keys: string[], width: number) {
  for (const key of keys) {
    expect(geometry.has(key), key).toBe(true)
    const box = geometry.get(key)!
    expect(box.left, key).toBe(0)
    expect(box.width, key).toBe(width)
  }
}

it.each([412, 844, 1200].flatMap(width => [true, false].flatMap(navigation =>
  [[28, 64], [64, 28]].map(([left, right]) => ({ width, navigation, left: left!, right: right! })),
)))(
  'pads the destination and conversation at $width with navigation=$navigation', async ({ width, navigation, left, right }) => {
    const height = width === 844 ? 412 : 915
    __setWindowDimensions({ width, height, scale: 1, fontScale: 1 })
    let tree!: GeometryTree
    const slots = () => navigation ? {
      composer: <ShellComposerMargin><Composer {...chat.composerProps} /></ShellComposerMargin>,
      tabBar: <BottomTabBar items={[{ id: 'today', label: 'Today', icon: () => <View style={{ width: 24, height: 24 }} /> }]} activeId="today" onSelect={vi.fn()} label="Navigation" />,
    } : { nav: false as const, action: <View testID="side-action" style={{ height: 48 }} /> }
    const content = (conversationOpen: boolean) => <Shell412 {...slots()} safeAreaTop
      conversationOpen={conversationOpen} conversation={<AstraConversation chat={chat} />} conversationLabel="chat.title">
      <View testID="side-content" style={{ flex: 1 }} />
    </Shell412>
    await renderer.act(() => { tree = renderer.create(content(false)) })
    try {
      safeArea.left = left
      safeArea.right = right
      for (const conversationOpen of [false, true]) {
        await renderer.act(() => tree.update(content(conversationOpen)))
        const shell = tree.root.findAll(node => typeof node.type === 'string' && node.props.testID === 'shell-412')[0]!
        const rootStyle = StyleSheet.flatten(shell.props.style as ViewStyle)
        expect(rootStyle.paddingLeft ?? rootStyle.paddingHorizontal ?? 0).toBe(0)
        expect(rootStyle.paddingRight ?? rootStyle.paddingHorizontal ?? 0).toBe(0)
        const geometry = measureSafeArea(tree.toJSON(), host => host.props.accessibilityLabel === 'common.closeConversation' ? 'conversation-close' : host.props.testID, { width, height })
        const surfaces = conversationOpen ? ['shell-conversation']
          : ['shell-background', 'shell-bottom', ...(navigation ? ['bottom-tab-destinations'] : [])]
        expectFullBleed(geometry, surfaces, width)
        const contentKeys = insetContentKeys(conversationOpen, navigation)
        for (const key of contentKeys) {
          expect(geometry.has(key), key).toBe(true)
          const box = geometry.get(key)!
          expect(box.left, key).toBeGreaterThanOrEqual(left)
          expect(box.left + box.width, key).toBeLessThanOrEqual(width - right)
        }
        const field = geometry.get('composer-field')
        if (field) {
          expect(field.left).toBeGreaterThanOrEqual(left + 16)
          expect(field.left + field.width).toBeLessThanOrEqual(width - right - 16)
        }
      }
    } finally {
      safeArea.left = 0
      safeArea.right = 0
      await renderer.act(() => tree.unmount())
    }
  },
)
