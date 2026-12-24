import { afterEach, expect, it, vi } from 'vitest'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { NotificationRow } from '@/components/navigation/notification-row'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { expectPersonalTextLayout } from '@/__tests__/support/personal-text'

const theme = vi.hoisted((): { mode: 'dark' | 'light' } => ({ mode: 'dark' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: theme.mode }) }))
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
let tree: ReactTestRenderer

function feedbackEvent(control: ReactTestInstance, name: string) {
  const handler = control.props[name]
  if (typeof handler !== 'function') throw new Error(`Missing feedback event: ${name}`)
  return handler()
}

afterEach(async () => { await act(() => tree.update(<></>)) })

it.each(['W'.repeat(60), 'Extraordinarily comprehensive internationalization responsibilities'])('keeps the complete title accessible and opens it without breaking words: %s', async (title) => {
  const item = createMockNotification({ title })
  const onOpen = vi.fn()
  const onDelete = vi.fn()
  await act(() => { tree = create(<NotificationRow item={item} onOpen={onOpen} onDelete={onDelete} />) })
  await expectPersonalTextLayout(tree.root, title)
  const buttons = tree.root.findAll((node) => String(node.type) === 'Pressable')
  expect(buttons[0]!.props.accessibilityLabel).toContain(title)
  const press = buttons[0]!.props.onPress
  if (typeof press !== 'function') throw new Error('Notification open action missing')
  await act(() => press())
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(item)
  expect(onDelete).not.toHaveBeenCalled()
})


it.each([false, true])('opens the row from its body and deletes only from its delete control, isRead=%s', async (isRead) => {
  const item = createMockNotification({ isRead, habitId: 'notification-fill', url: '/habits/notification-fill' })
  const onOpen = vi.fn()
  const onDelete = vi.fn()
  await act(() => { tree = create(<NotificationRow item={item} onOpen={onOpen} onDelete={onDelete} />) })
  const buttons = tree.root.findAll((node) => String(node.type) === 'Pressable')
  expect(buttons).toHaveLength(2)
  await act(() => (buttons[0]!.props.onPress as () => void)())
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(item)
  expect(onDelete).not.toHaveBeenCalled()
  await act(() => (buttons[1]!.props.onPress as () => void)())
  expect(onDelete).toHaveBeenCalledExactlyOnceWith(item)
  expect(onOpen).toHaveBeenCalledTimes(1)
  expect(StyleSheet.flatten(buttons[1]!.props.style as StyleProp<ViewStyle>)).toMatchObject({ width: 44, height: 44 })
})
