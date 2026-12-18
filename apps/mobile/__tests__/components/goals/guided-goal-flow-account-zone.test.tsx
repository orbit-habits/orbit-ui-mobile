import { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { enableTestFlags, resetTestFlags } from '@orbit/shared/test-support/flag-state'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { i18n } from '@/lib/i18n'
import { useAuthStore } from '@/stores/auth-store'
import { press, renderNavigation } from '../ui/navigation-render'

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }))
vi.mock('expo-device', () => ({ isDevice: false }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params), i18n }),
}))
vi.unmock('@/components/ui/date-field')

type Tree = ReturnType<typeof renderNavigation>
interface FieldProps { value: string; onChangeText: (value: string) => void; onSubmitEditing: () => void; accessibilityState?: { disabled?: boolean } }

const when = en.habits.flow.when
let client: QueryClient
const loadProfile = (timeZone: string | null) => act(async () => { client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone })); await new Promise((resolve) => setTimeout(resolve, 0)) })
function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf((node as { props?: { children?: unknown } } | null)?.props?.children ?? '')
}
const button = (tree: Tree, name: string) => tree.hosts().find((node) => node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel ?? textOf(node)).startsWith(name))!
const tap = (tree: Tree, name: string) => act(async () => { press(button(tree, name)); await Promise.resolve() })
const field = (tree: Tree, label: string) => tree.hosts().find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label)!.props as unknown as FieldProps
const type = (tree: Tree, label: string, value: string) => act(async () => { field(tree, label).onChangeText(value); await Promise.resolve() })
const deadline = (tree: Tree) => button(tree, 'By when').props.accessibilityLabel
const lastDayOfYear = (tree: Tree) => button(tree, 'December 31, 2026').props.accessibilityState
const closeCalendar = (tree: Tree) => act(async () => { press(tree.hosts().filter((node) => node.props.accessibilityLabel === 'attempt-dismiss').at(-1)!); await Promise.resolve() })
const mount = (element: React.ReactElement) => renderNavigation(<QueryClientProvider client={client}>{element}</QueryClientProvider>)

async function openDeadline() {
  const tree = mount(<CreateGoalSheet open onClose={vi.fn()} initialHabitIds={['h1']} />)
  await type(tree, 'What do you want to reach?', 'Run'); await tap(tree, 'Continue'); await tap(tree, 'Progress')
  await type(tree, 'How much?', '5'); await type(tree, 'Of what?', 'km'); await tap(tree, 'Continue')
  return tree
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  useAuthStore.setState({ isAuthenticated: true })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  enableTestFlags('orbit_guided_flows')
})
afterEach(() => { resetTestFlags(); client.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the By when step on Android before the profile loads', () => {
  it('holds the date cards and typed words while the zone is unknown, then reads them in the late zone', async () => {
    const tree = await openDeadline()
    for (const name of ['This month', 'This year']) expect(button(tree, name).props.accessibilityState).toMatchObject({ busy: true, disabled: true })
    await type(tree, when.freeLabel, 'tomorrow')
    expect(button(tree, 'Continue').props.accessibilityState).toMatchObject({ busy: true })
    await act(async () => { field(tree, when.freeLabel).onSubmitEditing(); await Promise.resolve() })
    expect(tree.hosts().map(textOf)).not.toContain(when.unresolved)
    expect(field(tree, when.freeLabel).value).toBe('tomorrow')
    await tap(tree, when.calendar)
    expect(lastDayOfYear(tree)).toMatchObject({ disabled: false })
    await loadProfile('Pacific/Auckland')
    expect(lastDayOfYear(tree)).toMatchObject({ disabled: true })
    await closeCalendar(tree)
    expect(button(tree, 'This month').props.accessibilityState).toMatchObject({ disabled: false })
    await tap(tree, 'Continue')
    expect(deadline(tree)).toContain('01/02/2027')
    tree.unmount()
  })

  it('keeps a picked date and No deadline usable while the zone is unknown', async () => {
    const tree = await openDeadline()
    await tap(tree, when.calendar)
    expect(lastDayOfYear(tree)).toMatchObject({ disabled: false })
    expect(button(tree, 'December 30, 2026').props.accessibilityState).toMatchObject({ disabled: false })
    await tap(tree, 'December 31, 2026')
    await loadProfile('Pacific/Auckland')
    expect(deadline(tree)).toContain('12/31/2026')
    await tap(tree, 'By when'); await tap(tree, 'No deadline')
    expect(deadline(tree)).toContain(en.goals.flow.deadline.none)
    tree.unmount()
  })

  it('reads a null profile zone as UTC', async () => {
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    const tree = await openDeadline()
    await tap(tree, 'This month')
    expect(deadline(tree)).toContain('12/31/2026')
    tree.unmount()
  })
})
