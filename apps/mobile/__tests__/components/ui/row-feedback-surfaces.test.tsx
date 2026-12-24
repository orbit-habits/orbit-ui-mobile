import { afterEach, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { PickerRow } from '@/components/ui/picker-row'
import { ListRow } from '@/components/ui/list-row'
import { HabitBlockRow } from '@/components/chat/habit-block-row'
import { createTokensV2 } from '@/lib/theme'

const theme = vi.hoisted((): { mode: 'light' | 'dark' } => ({ mode: 'dark' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: theme.mode }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (time: string) => time }) }))
let tree: ReactTestRenderer

afterEach(async () => { await act(() => tree.unmount()) })

function scales(host: { findAll: (predicate: (node: any) => boolean) => any[] }) {
  return host.findAll((node) => typeof node.type === 'string' && ['press-scale', 'list-row-content'].includes(node.props['data-slot']))
    .map((node) => (StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>).transform as { scale: number }[])[0]!.scale)
}

it.each((['dark', 'light'] as const).flatMap((mode) => (['list', 'habit block', 'picker'] as const).map((surface) => ({ mode, surface }))))('presses the whole $surface row as one scale, with no fill, in $mode', async ({ mode, surface }) => {
  theme.mode = mode
  const tokens = createTokensV2('orange', mode)
  const action = { icon: 'trash', label: 'Delete', onPress: vi.fn() }
  const rows = {
    picker: <PickerRow name="Picker" selected={false} disabled={false} onToggle={vi.fn()} value="Value" />,
    list: <ListRow title="Row" description="Description" onClick={vi.fn()} action={action} />,
    'habit block': <HabitBlockRow title="Row" control={<ListRow title="Trailing" readOnly />} onOpen={vi.fn()} />,
  }
  await act(() => { tree = create(rows[surface]) })
  const body = tree.root.findAll((node) => String(node.type) === 'Pressable')[0]!
  const fills = () => tree.root.findAll((node) => {
    if (String(node.type) !== 'View') return false
    const style = StyleSheet.flatten((node.props.style as StyleProp<ViewStyle>) ?? {})
    return style.backgroundColor === tokens.bgHover && style.position === 'absolute'
  })
  const rest = scales(body)
  expect(rest.length).toBeGreaterThan(0)
  expect(rest.every((scale) => scale === 1)).toBe(true)
  await act(() => (body.props.onPressIn as () => void)())
  expect(scales(body).some((scale) => scale < 1), 'the pressed row shrinks its content').toBe(true)
  expect(fills(), 'no fill behind the pressed row').toHaveLength(0)
  await act(() => (body.props.onPressOut as () => void)())
  expect(scales(body)).toEqual(rest)
})
