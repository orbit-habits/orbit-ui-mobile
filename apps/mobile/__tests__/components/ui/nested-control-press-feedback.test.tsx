import type { ReactElement } from 'react'
import { Pressable, StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { act, create } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { profileKeys } from '@orbit/shared/query'
import { createMockNotification, createMockProfile } from '@orbit/shared/__tests__/factories'
import { pressFace } from '@/__tests__/support/press-feedback'
import { ListRow } from '@/components/ui/list-row'
import { NotificationRow } from '@/components/navigation/notification-row'
import { PickerRow } from '@/components/ui/picker-row'
import { createTokensV2 } from '@/lib/theme'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const tokens = createTokensV2('orange', 'dark')

interface FeedbackNode {
  type: unknown
  props: {
    testID?: string
    accessibilityLabel?: string
    accessibilityRole?: string
    style?: StyleProp<TextStyle>
    'data-slot'?: string
    onPressIn?: (event?: object) => void
    onPressOut?: (event?: object) => void
    onHoverIn?: (event?: object) => void
    onHoverOut?: (event?: object) => void
    onFocus?: (event?: object) => void
    onBlur?: (event?: object) => void
    onTouchStart?: () => void
    onTouchEnd?: () => void
    onTouchCancel?: () => void
    onPointerEnter?: () => void
    onPointerLeave?: () => void
    children?: unknown
  }
}

interface FeedbackTree {
  root: { findAll: (predicate: (node: FeedbackNode) => boolean) => FeedbackNode[] }
  unmount: () => void
}

const trees: FeedbackTree[] = []
afterEach(() => { void act(() => { trees.splice(0).forEach((tree) => tree.unmount()) }) })

function mount(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile())
  let tree!: FeedbackTree
  void act(() => { tree = create(<QueryClientProvider client={client}>{element}</QueryClientProvider>) })
  trees.push(tree)
  return tree
}

async function trigger(node: FeedbackNode, handler: 'onPressIn' | 'onPressOut' | 'onHoverIn' | 'onHoverOut' | 'onFocus' | 'onBlur') {
  await act(() => { node.props[handler]?.({}) })
}

function pressable(tree: FeedbackTree, label: string) {
  return tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === label)[0]!
}


function faceScale(control: FeedbackNode & { findAll?: unknown }) {
  const host = control as unknown as Parameters<typeof pressFace>[0] & { findAll: (predicate: (node: FeedbackNode) => boolean) => FeedbackNode[] }
  const face = pressFace(host) ?? host.findAll((node) => typeof node.type === 'string' && ['press-scale', 'list-row-content'].includes(String(node.props['data-slot'])))[0]
  return (StyleSheet.flatten(face?.props.style as StyleProp<ViewStyle>).transform as { scale: number }[] | undefined)?.[0]?.scale
}

interface Surface {
  name: string
  render: () => FeedbackTree
  body: (tree: FeedbackTree) => FeedbackNode
  nested: (tree: FeedbackTree) => FeedbackNode
}

const notification = createMockNotification({ id: 'nested', title: 'Reminder', isRead: false })

const surfaces: Surface[] = [
  {
    name: 'Avisos notification row',
    render: () => mount(<NotificationRow item={notification} onOpen={vi.fn()} onDelete={vi.fn()} />),
    body: (tree) => tree.root.findAll((node) => node.type === 'Pressable')[0]!,
    nested: (tree) => pressable(tree, 'notifications.deleteNotification'),
  },
  {
    name: 'list row with a trailing action',
    render: () => mount(<ListRow title="Morning run" onClick={vi.fn()} action={{ icon: 'trash', label: 'Remove row', onPress: vi.fn() }} />),
    body: (tree) => tree.root.findAll((node) => node.type === 'Pressable')[0]!,
    nested: (tree) => pressable(tree, 'Remove row'),
  },
]

function textColor(tree: FeedbackTree, text: string) {
  const node = tree.root.findAll((candidate) => candidate.type === 'Text' && candidate.props.children === text && (candidate.props as { importantForAccessibility?: string }).importantForAccessibility !== 'no-hide-descendants')[0]!
  return StyleSheet.flatten(node.props.style).color
}

function pressed(tree: FeedbackTree) {
  return tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'picker-row-feedback' || node.props['data-slot'] === 'list-row-fill' || node.props.testID === 'notification-row-feedback')
}

describe('one active press for a nested control on Android', () => {
  it.each(surfaces)('scales only the pressed part of the $name, never the part around it', async (surface) => {
    const tree = surface.render()
    const body = () => surface.body(tree)
    const nested = () => surface.nested(tree)
    expect(faceScale(body())).toBe(1)
    expect(faceScale(nested())).toBe(1)
    await trigger(nested(), 'onPressIn')
    expect(faceScale(nested()), `${surface.name}: the pressed control shrinks`).toBeLessThan(1)
    expect(faceScale(body()), `${surface.name}: the body stays still`).toBe(1)
    await trigger(nested(), 'onPressOut')
    expect(faceScale(nested())).toBe(1)
    await trigger(body(), 'onPressIn')
    expect(faceScale(body()), `${surface.name}: the pressed body shrinks`).toBeLessThan(1)
    expect(faceScale(nested()), `${surface.name}: the control stays still`).toBe(1)
    await trigger(body(), 'onPressOut')
    expect(faceScale(body())).toBe(1)
    expect(pressed(tree), 'a press paints no fill').toHaveLength(0)
  })

  it.each(surfaces)('paints no hover or focus fill on the $name', async (surface) => {
    const tree = surface.render()
    for (const control of [() => surface.nested(tree), () => surface.body(tree)]) {
      for (const [on, off] of [['onHoverIn', 'onHoverOut'], ['onFocus', 'onBlur']] as const) {
        await trigger(control(), on)
        expect(pressed(tree)).toHaveLength(0)
        expect(faceScale(control())).toBe(1)
        await trigger(control(), off)
      }
    }
  })

  it('keeps the proposed title of a picker row in its quiet tone until its body is focused', async () => {
    for (const render of [
      () => mount(<PickerRow proposed name="Morning" selected={false} disabled={false} onToggle={vi.fn()} value="" valueHidden>
        <Pressable accessibilityRole="button" accessibilityLabel="Edit tag: Morning" onPress={vi.fn()} /></PickerRow>),
    ]) {
      const tree = render()
      expect(textColor(tree, 'Morning')).toBe(tokens.fg3)
      await trigger(pressable(tree, 'Morning'), 'onFocus')
      expect(textColor(tree, 'Morning')).toBe(tokens.fg2)
    }
  })
})
