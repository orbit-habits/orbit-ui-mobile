import React from 'react'
import { StyleSheet, type ViewStyle } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import type { HabitsFilter, NormalizedHabit } from '@orbit/shared/types/habit'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import SearchScreen from '@/app/search'
import { i18n } from '@/lib/i18n'
import { SceneSlot } from '@/components/kit/scene-slot'
import { renderedText } from '../../support/react-test-renderer'

vi.unmock('react-i18next')
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
const mocks = vi.hoisted(() => ({ query: vi.fn(), showError: vi.fn(), push: vi.fn(), back: vi.fn(), log: vi.fn(), skip: vi.fn(), retry: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: mocks.push, back: mocks.back }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useSearchHabits: (filters: HabitsFilter) => mocks.query(filters) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: mocks.showError }) }))
vi.mock('@/hooks/use-habit-logging', () => ({ useLogHabit: () => ({ mutate: mocks.log, isPending: false }), useSkipHabit: () => ({ mutate: mocks.skip, isPending: false }) }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => true }))

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
type Tree = import('react-test-renderer').ReactTestRenderer
type Node = import('react-test-renderer').ReactTestInstance
let tree: Tree

function result(habits: NormalizedHabit[], { pending = false, error = false, totalPages = 1 } = {}) {
  return {
    data: { topLevelHabits: habits, habitsById: new Map(habits.map((habit) => [habit.id, habit])), childrenByParent: new Map(), totalCount: habits.length, totalPages, currentPage: 1 },
    isPending: pending, isFetching: pending, isSuccess: !pending && !error, isError: error, refetch: mocks.retry,
  }
}
const habit = (id: string, title: string) => createMockHabit({ id, title, searchMatches: [{ field: 'title', value: null }] })

async function mount(locale: 'en' | 'pt-BR' = 'pt-BR') {
  await i18n.changeLanguage(locale)
  await TestRenderer.act(() => { tree = TestRenderer.create(<I18nextProvider i18n={i18n}><SearchScreen /></I18nextProvider>) })
  return locale === 'en' ? en : ptBR
}
const hosts = (predicate: (node: Node) => boolean) => tree.root.findAll((node) => typeof node.type === 'string' && predicate(node))
const byTestId = (testID: string) => hosts((node) => node.props.testID === testID)
const isText = (node: Node) => String(node.type) === 'Text'
const texts = () => hosts(isText).map((node) => renderedText(node.props.children))
const input = () => hosts((node) => String(node.type) === 'TextInput')[0]!
const headers = () => hosts((node) => isText(node) && node.props.accessibilityRole === 'header').map((node) => renderedText(node.props.children))
const sceneAct = () => (tree.root.findAll((node) => node.type === SceneSlot)[0]!.props.scene as { act: string }).act
const announced = async () => { await TestRenderer.act(() => { vi.advanceTimersByTime(1100) }); return renderedText(byTestId('search-line-status')[0]!.props.children) }
function control(label: string) {
  const found = tree.root.findAll((node) => String(node.type) === 'Pressable' && (node.props.accessibilityLabel === label || node.findAll((child) => String(child.type) === 'Text' && child.props.children === label).length > 0))[0]
  if (!found) throw new Error(`Missing control: ${label}`)
  return found
}
async function press(label: string) {
  await TestRenderer.act(() => { (control(label).props.onPress as () => void)() })
}
async function type(query: string) {
  await TestRenderer.act(() => { (input().props.onChangeText as (value: string) => void)(query) })
  await TestRenderer.act(() => { vi.advanceTimersByTime(300) })
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.query.mockReturnValue(result([]))
})
afterEach(async () => {
  await TestRenderer.act(() => { tree.unmount() })
  vi.useRealTimers()
})

describe('the search page', () => {
  it.each([['off', false], ['on', true]] as const)('is the same page with the guided flows %s: one field that names the question, and no Orbit drawn by the page', async (_name, guided) => {
    if (guided) enableTestFlags('orbit_guided_flows')
    const messages = await mount('en')
    expect(hosts((node) => String(node.type) === 'TextInput')).toHaveLength(1)
    expect(input().props.accessibilityLabel).toBe(messages.habits.search.question)
    expect(input().props.placeholder).toBe(messages.habits.search.title)
    expect(byTestId('orbit-mascot')).toHaveLength(0)
    expect(sceneAct()).toBe('search')
  })

  it('asks the scene for the guide while results show, and for the search again when they go', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await mount('en')
    await type('walk')
    expect(sceneAct()).toBe('guide')
    await type('')
    expect(sceneAct()).toBe('search')
  })

  it.each(['en', 'pt-BR'] as const)('shows the command groups before a query in %s: actions and destinations, with the create command first', async (locale) => {
    const messages = await mount(locale)
    expect(headers()).toEqual([messages.command.groups.actions, messages.command.groups.destinations])
    for (const label of [messages.command.createHabit, messages.command.logHabit, messages.command.skipHabit]) expect(control(label)).toBeDefined()
  })

  it.each([
    { locale: 'pt-BR' as const, count: 1, line: 'Achei 1 hábito.' },
    { locale: 'pt-BR' as const, count: 3, line: 'Achei 3 hábitos.' },
    { locale: 'en' as const, count: 1, line: 'I found 1 habit.' },
    { locale: 'en' as const, count: 3, line: 'I found 3 habits.' },
  ])('says the count in one polite live region after a pause, in $locale for $count', async ({ locale, count, line }) => {
    mocks.query.mockReturnValue(result(Array.from({ length: count }, (_, index) => habit(`habit-${index}`, `Walk ${index}`))))
    await mount(locale)
    await type('walk')
    const status = byTestId('search-line-status')[0]!
    expect(status.props.accessibilityLiveRegion).toBe('polite')
    expect(renderedText(status.props.children)).toBe('')
    expect(await announced()).toBe(line)
    expect(hosts((node) => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith(locale === 'en' ? 'Open Walk' : 'Abrir Walk'))).toHaveLength(count)
  })

  it('changes the sentence with the result set and sends no request other than the search', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk'), habit('run', 'Run')]))
    await mount()
    await type('a')
    expect(await announced()).toBe('Achei 2 hábitos.')
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await type('wa')
    expect(await announced()).toBe('Achei 1 hábito.')
    expect(new Set(mocks.query.mock.calls.map(([filters]) => JSON.stringify(filters)))).toEqual(new Set([
      JSON.stringify({ search: '', page: 1, pageSize: 20 }),
      JSON.stringify({ search: 'a', page: 1, pageSize: 20 }),
      JSON.stringify({ search: 'wa', page: 1, pageSize: 20 }),
    ]))
  })

  it('keeps the field mounted with its text when the first letter moves the page from the commands to the results', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await mount()
    const before = input()
    await type('w')
    expect(input()).toBe(before)
    expect(input().props.value).toBe('w')
  })

  it.each(['en', 'pt-BR'] as const)('clears the query from the top control in %s, and the control shows only while there is a query', async (locale) => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    const messages = await mount(locale)
    expect(() => control(messages.common.clear)).toThrow('Missing control')
    await type('walk')
    expect(input().props.value).toBe('walk')
    await press(messages.common.clear)
    await TestRenderer.act(() => { vi.advanceTimersByTime(300) })
    expect(input().props.value).toBe('')
    expect(() => control(messages.common.clear)).toThrow('Missing control')
  })

  it.each(['en', 'pt-BR'] as const)('names a miss in %s, and keeps the create action with its request', async (locale) => {
    const messages = await mount(locale)
    await type('yoga')
    expect(await announced()).toBe(locale === 'en' ? 'Nothing found for “yoga”' : 'Nada encontrado para “yoga”')
    expect(texts()).toContain(messages.habits.search.emptyBody)
    expect(sceneAct()).toBe('search')
    await press(messages.habits.search.create)
    expect(mocks.push).toHaveBeenCalledWith('/habits/new?title=yoga&from=%2Fsearch')
  })

  it('shows the load error with its retry, and the retry runs the search again', async () => {
    mocks.query.mockReturnValue(result([], { error: true }))
    await mount()
    await type('walk')
    expect(texts()).toContain(ptBR.habits.search.loadError)
    await press(ptBR.common.retry)
    expect(mocks.retry).toHaveBeenCalledTimes(1)
  })

  it('draws no skeleton in the short wait, then one searching status with three rows, and takes it away when the search answers', async () => {
    mocks.query.mockReturnValue(result([], { pending: true }))
    await mount('en')
    await TestRenderer.act(() => { (input().props.onChangeText as (value: string) => void)('walk') })
    expect(byTestId('search-skeleton')).toHaveLength(0)
    await TestRenderer.act(() => { vi.advanceTimersByTime(600) })
    const skeleton = byTestId('search-skeleton')
    expect(skeleton.map((node) => node.props.accessibilityLabel)).toEqual([en.habits.search.searching])
    expect(skeleton[0]!.findAll((node) => typeof node.type === 'string' && node.props.testID === 'search-skeleton-row')).toHaveLength(3)
    expect(hosts((node) => (node.props.accessibilityState as { busy?: boolean } | undefined)?.busy === true && String(node.type) === 'ScrollView')).toHaveLength(1)
    expect(input().props.value).toBe('walk')
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await type('walks')
    expect(byTestId('search-skeleton')).toHaveLength(0)
    expect(await announced()).toBe('I found 1 habit.')
  })

  it('opens the habit through the current route on a row press', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await mount('en')
    await type('walk')
    await press('Open Walk in the name')
    expect(mocks.push).toHaveBeenCalledWith('/habits/walk')
  })

  it('keeps the previous and the next control with the page requests', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')], { totalPages: 2 }))
    await mount('en')
    await type('walk')
    expect(() => control(en.habits.search.previous)).toThrow()
    await press(en.habits.search.next)
    expect(mocks.query).toHaveBeenLastCalledWith({ search: 'walk', page: 2, pageSize: 20 })
    expect(() => control(en.habits.search.next)).toThrow()
    await press(en.habits.search.previous)
    expect(mocks.query).toHaveBeenLastCalledWith({ search: 'walk', page: 1, pageSize: 20 })
  })

  it('keeps the log page and the skip page with their requests, and the back control leaves one page at a time', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await mount('en')
    await press(en.command.logHabit)
    expect(headers()).not.toContain(en.command.groups.actions)
    await press('Walk')
    expect(mocks.log).toHaveBeenCalledWith({ habitId: 'walk', intent: 'log' }, expect.objectContaining({ onSuccess: expect.any(Function) }))
    await press(en.common.back)
    expect(mocks.back).not.toHaveBeenCalled()
    expect(headers()).toContain(en.command.groups.actions)
    await press(en.command.skipHabit)
    await press('Walk')
    expect(mocks.skip).toHaveBeenCalledWith({ habitId: 'walk' }, expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }))
    const { onError } = mocks.skip.mock.calls[0]![1] as { onError: () => void }
    await TestRenderer.act(() => { onError() })
    expect(mocks.showError).toHaveBeenCalledWith(en.errors.updateHabit)
    await press(en.common.back)
    await press(en.common.back)
    expect(mocks.back).toHaveBeenCalledTimes(1)
    await press(en.command.createHabit)
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/new?from=%2Fsearch')
  })

  it('gives every row, command and the field a target of at least 44', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await mount('en')
    await type('a')
    for (const label of ['Open Walk in the name', en.command.createHabit]) {
      const node = control(label)
      const style = node.props.style as ((state: { pressed: boolean }) => ViewStyle) | ViewStyle
      const flat = StyleSheet.flatten<ViewStyle>(typeof style === 'function' ? style({ pressed: false }) : style)
      expect(flat.minHeight).toBeGreaterThanOrEqual(44)
    }
    expect((StyleSheet.flatten(input().props.style) as { minHeight?: number }).minHeight).toBeGreaterThanOrEqual(44)
  })

  it('starts no entrance animation on the rows for a keystroke', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await mount('en')
    await type('w')
    await type('wa')
    const list = hosts((node) => String(node.type) === 'ScrollView')[0]!
    expect(list.findAll((node) => typeof node.type === 'string' && (node.props.entering !== undefined || node.props.layout !== undefined || node.type.startsWith('Animated')))).toHaveLength(0)
  })

  it('finds no result dialog on the search screen', async () => {
    mocks.query.mockReturnValue(result([habit('walk', 'Walk')]))
    await mount()
    await type('walk')
    expect(texts()).not.toContain(ptBR.result.title)
    expect(byTestId('result-dialog')).toHaveLength(0)
  })
})
