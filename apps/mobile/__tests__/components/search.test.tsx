import { measureClampedPersonalText } from '@/__tests__/support/personal-text'
import React from 'react'
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import Yoga, { type Node as YogaNode } from 'yoga-layout'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import type { HabitsFilter, NormalizedHabit } from '@orbit/shared/types/habit'
import { createPaginatedSchema, habitScheduleItemSchema } from '@orbit/shared/types/habit'
import { normalizeHabitQueryData } from '@orbit/shared/utils'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { controlName, renderedText } from '../support/react-test-renderer'
import SearchScreen from '@/app/search'
import { Skeleton } from '@/components/ui/skeleton'
import { Check, Circle } from '@/components/ui/icons'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { createTokensV2, kitType } from '@/lib/theme'
import { HabitCheck } from '@/components/habits/habit-check'
import { i18n } from '@/lib/i18n'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'

vi.unmock('react-i18next')
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
const mocks = vi.hoisted(() => ({ timeZone: 'UTC', theme: 'dark', online: true, query: vi.fn(), showError: vi.fn(), pending: false, push: vi.fn(), back: vi.fn(), log: vi.fn(), skip: vi.fn((_input: { habitId: string; date: string }) => Promise.resolve()), retry: vi.fn() }))
vi.mock('@/lib/use-app-theme', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/use-app-theme')>()
  return { useAppTheme: () => ({ ...original.useAppTheme(), currentTheme: mocks.theme }) }
})
vi.mock('expo-router', () => ({ useRouter: () => ({ push: mocks.push, back: mocks.back }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useSearchHabits: (filters: HabitsFilter) => mocks.query(filters) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: mocks.timeZone } }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: mocks.showError }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: mocks.log, isPending: mocks.pending }),
  useSkipHabit: () => ({ mutateAsync: mocks.skip, isPending: mocks.pending }) }
})
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => true }))

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
type Tree = import('react-test-renderer').ReactTestRenderer
let tree: Tree

function result(habits: NormalizedHabit[], pending = false, error = false) {
  return { data: { topLevelHabits: habits, habitsById: new Map(habits.map((habit) => [habit.id, habit])), childrenByParent: new Map(), totalCount: habits.length, totalPages: habits.length === 20 ? 2 : 1, currentPage: 1 }, isPending: pending, isFetching: pending, isSuccess: !pending && !error, isError: error, refetch: mocks.retry }
}

async function mount(locale = 'en') {
  await i18n.changeLanguage(locale)
  await TestRenderer.act(() => { tree = TestRenderer.create(<I18nextProvider i18n={i18n}><SearchScreen /></I18nextProvider>) })
}

function descendantResult(depth: number) {
  const target = { ...createMockHabit({ id: 'child', title: 'Walk to the shop', searchMatches: [{ field: 'title', value: null }] }), children: [] }
  const branch = depth === 1 ? target : {
    ...createMockHabit({ id: 'middle', title: 'Errands', hasSubHabits: true, searchMatches: [{ field: 'child', value: target.title }] }), children: [target],
  }
  const response = createPaginatedSchema(habitScheduleItemSchema).parse({
    items: [{
      ...createMockHabit({ id: 'parent', title: 'House routine', hasSubHabits: true, searchMatches: depth === 1 ? [{ field: 'child', value: target.title }] : null }),
      linkedGoals: [], children: [{ ...createMockHabit({ id: 'sibling', title: 'Wash dishes' }), children: [] }, branch],
    }],
    page: 1, pageSize: 20, totalCount: 1, totalPages: 1,
  })
  return { ...result([]), data: normalizeHabitQueryData(response.items, response) }
}

function text() { return tree.root.findAll((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children)).join(' ') }
function host(kind: string, testID?: string) {
  const node = tree.root.findAll((node) => String(node.type) === kind && (testID === undefined || node.props.testID === testID))[0]
  if (!node) throw new Error('Missing ' + kind)
  return node
}
function input() { return host('TextInput') }
async function announced() {
  await TestRenderer.act(() => { vi.advanceTimersByTime(1100) })
  return status()
}
function status() { return renderedText(host('Text', 'search-line-status').props.children) }
async function type(query: string) {
  await TestRenderer.act(() => { (input().props.onChangeText as (value: string) => void)(query) })
  await TestRenderer.act(() => { vi.advanceTimersByTime(300) })
}
async function pressLabel(label: string) {
  const control = tree.root.findAll((node) => String(node.type) === 'Pressable' && (node.props.accessibilityLabel === label || node.findAll(child => String(child.type) === 'Text' && child.props.children === label).length > 0))[0]
  if (!control || typeof control.props.onPress !== 'function') throw new Error('Missing control: ' + label)
  const onPress = control.props.onPress as () => void
  await TestRenderer.act(() => { onPress() })
}
async function pressText(label: string) {
  const control = tree.root.findAll((node) => String(node.type) === 'Pressable' && (node.props.accessibilityLabel === label || node.findAll(child => String(child.type) === 'Text' && child.props.children === label).length > 0))[0]
  if (!control || typeof control.props.onPress !== 'function') throw new Error('Missing control: ' + label)
  const onPress = control.props.onPress as () => void
  await TestRenderer.act(() => { onPress() })
}

type SearchTestInstance = import('react-test-renderer').ReactTestInstance & { parent: SearchTestInstance | null }

function backgroundLayers(element: SearchTestInstance, pressed: boolean) {
  const layers: string[] = []
  for (let ancestor: SearchTestInstance | null = element; ancestor; ancestor = ancestor.parent) {
    if (typeof ancestor.type !== 'string') continue
    const style = typeof ancestor.props.style === 'function' ? ancestor.props.style({ pressed }) : ancestor.props.style
    const background = StyleSheet.flatten(style)?.backgroundColor
    if (typeof background === 'string') layers.unshift(background)
  }
  return layers
}

function expectMatchContrast(row: import('react-test-renderer').ReactTestInstance, label: string, hasFragment: boolean, tokens: ReturnType<typeof createTokensV2>) {
  const match = row.findAll((node) => String(node.type) === 'Text' && controlName(node).startsWith(label))[0]!
  let matchStyle = StyleSheet.flatten(match.props.style) as TextStyle
  expect(matchStyle).toMatchObject({ color: tokens.fg3, fontSize: kitType.note.fontSize, fontFamily: kitType.note.fontFamily })
  const fragments = row.findAll((node) => String(node.type) === 'Text' && renderedText(node.props.children).trim() === '“walking”' && node !== match)
  expect(fragments).toHaveLength(hasFragment ? 1 : 0)
  for (const pressed of [false, true]) {
    matchStyle = StyleSheet.flatten(match.props.style) as TextStyle
    const layers = backgroundLayers(match, pressed)
    expect(layers).toEqual([tokens.bg])
    expect(contrastOnSurface(String(matchStyle.color), layers)).toBeGreaterThanOrEqual(4.5)
    for (const quote of fragments) {
      const color = String((StyleSheet.flatten(quote.props.style) as TextStyle).color)
      expect(color).toBe(tokens.fg2)
      expect(contrastOnSurface(color, layers)).toBeGreaterThanOrEqual(4.5)
    }
  }
}

function applyHorizontalStyle(node: YogaNode, style: Record<string, unknown>) {
  if (typeof style.flex === 'number') node.setFlex(style.flex)
  if (typeof style.width === 'number' || style.width === '100%') node.setWidth(style.width)
  if (typeof style.minWidth === 'number') node.setMinWidth(style.minWidth)
  if (style.flexDirection === 'row') node.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
  if (style.alignItems === 'center') node.setAlignItems(Yoga.ALIGN_CENTER)
  applyBorderWidths(node, style)
  for (const [property, edge] of [['padding', Yoga.EDGE_ALL], ['paddingHorizontal', Yoga.EDGE_HORIZONTAL], ['paddingLeft', Yoga.EDGE_LEFT], ['paddingRight', Yoga.EDGE_RIGHT]] as const) {
    const padding = style[property]
    if (typeof padding === 'number') node.setPadding(edge, padding)
  }
}

function horizontalBounds(element: import('react-test-renderer').ReactTestInstance, width: number) {
  const ancestors = []
  for (let current: SearchTestInstance | null = element; current; current = current.parent) {
    if (typeof current.type === 'string') ancestors.unshift(current)
  }
  const nodes: YogaNode[] = []
  for (const ancestor of ancestors) {
    const node = Yoga.Node.create()
    const rowStyle = typeof ancestor.props.style === 'function' ? ancestor.props.style({ pressed: false }) : ancestor.props.style
    applyHorizontalStyle(node, StyleSheet.flatten([rowStyle, ancestor.props.contentContainerStyle]) ?? {})
    nodes.at(-1)?.insertChild(node, 0)
    nodes.push(node)
  }
  const root = nodes[0]!
  try {
    root.calculateLayout(width, 915, Yoga.DIRECTION_LTR)
    const left = nodes.reduce((total, node) => total + node.getComputedLeft(), 0)
    return { left, right: left + nodes.at(-1)!.getComputedWidth() }
  } finally { root.freeRecursive() }
}

it('excludes General habits only from the Skip page', async () => {
  mocks.query.mockReturnValue(result([
    createMockHabit({ id: 'general', title: 'Undated routine', isGeneral: true, frequencyUnit: null }),
    createMockHabit({ id: 'daily', title: 'Daily walk' }),
  ]))
  await mount()
  await pressLabel('Log a habit')
  expect(text()).toContain('Undated routine')
  await TestRenderer.act(() => { expect(dismissTopOverlay('system-back')).toBe(true) })
  await pressLabel('Skip a habit')
  expect(text()).toContain(en.command.page.skip)
  expect(text()).not.toContain('Undated routine')
  await pressLabel('Daily walk')
  expect(mocks.skip).toHaveBeenCalledWith({ habitId: 'daily', date: expect.any(String) })
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.pending = false
  mocks.theme = 'dark'
  mocks.timeZone = 'UTC'
  mocks.query.mockReturnValue(result([]))
})
afterEach(async () => {
  await TestRenderer.act(() => tree.update(<></>))
  vi.useRealTimers()
  mocks.online = true
})

describe('mobile search', () => {
  it('opens the create flow offline with no refusal, because Android saves a new habit offline', async () => {
    mocks.online = false
    mocks.query.mockReturnValue(result([]))
    await mount()
    await type('yoga')
    await pressLabel(en.habits.search.create)
    expect(mocks.push).toHaveBeenCalledWith('/habits/new?title=yoga&from=%2Fsearch')
    expect(text().split(en.offline.create.title)).toHaveLength(2)
    expect(text()).not.toContain(en.offline.create.reason)
  })

  it.each(['en', 'pt-BR'])('keeps logged bad tasks findable as slips outside completed results in %s', async (locale) => {
    const messages = locale === 'en' ? en : ptBR
    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'slip', title: 'Coders slip', frequencyUnit: null, isBadHabit: true, isCompleted: true, completedOn: '2026-09-30' }),
      createMockHabit({ id: 'logged-slip', title: 'Coders logged slip', frequencyUnit: null, isBadHabit: true, isLoggedInRange: true }),
      createMockHabit({ id: 'done', title: 'Coders done', frequencyUnit: null, isCompleted: true }),
    ]))
    await mount(locale)
    await type('coders')
    const header = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'header' && renderedText(node.props.children) === messages.charts.bar.completed)[0]!
    const sectionRows = header.parent!.parent!.findAll((node) => String(node.type) === 'Pressable' && node.props.role === 'button')
    expect(sectionRows).toHaveLength(1)
    expect(sectionRows[0]!.props.accessibilityLabel).toContain('Coders done')
    for (const title of ['Coders slip', 'Coders logged slip']) {
      const row = tree.root.findAll((node) => String(node.type) === 'Pressable' && String(node.props.accessibilityLabel).includes(title))[0]!
      expect(row.props.accessibilityLabel).toContain(messages.habits.statusDot.bad)
      expect(row.props.accessibilityLabel).not.toContain(messages.habits.statusDot.done)
      expect(row.findAll((node) => node.type === HabitCheck && node.props.status === 'done')).toHaveLength(0)
      await pressLabel(String(row.props.accessibilityLabel))
    }
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/logged-slip')
  })

  it.each((['light', 'dark'] as const).flatMap((theme) => ['en', 'pt-BR'].map((locale) => ({ theme, locale }))))('shows completion sections, labels and completed-only pages in $theme in $locale', async ({ theme, locale }) => {
    mocks.theme = theme
    vi.setSystemTime(new Date('2026-10-31T01:00:00Z'))
    mocks.timeZone = 'America/Los_Angeles'
    const messages = locale === 'en' ? en : ptBR
    const response = createPaginatedSchema(habitScheduleItemSchema).parse({
      items: [
        { ...createMockHabit({ id: 'logged', title: 'Read coders', isLoggedInRange: true, instances: [{ date: '2026-10-30', status: 'Completed', logId: 'positive-log' }] }), children: [], linkedGoals: [] },
        { ...createMockHabit({ id: 'skipped', title: 'Skip coders', isSkippedOnDate: true }), children: [], linkedGoals: [] },
        { ...createMockHabit({ id: 'weekly', title: 'Weekly check coders board', dueDate: '2026-11-01', scheduledDates: ['2026-11-01'] }), children: [], linkedGoals: [] },
        { ...createMockHabit({ id: 'profile', title: 'Profile linkedin', frequencyUnit: null, isCompleted: true, completedOn: '2026-09-30', position: 9 }), children: [], linkedGoals: [] },
        { ...createMockHabit({ id: 'unknown', title: 'Older profile', frequencyUnit: null, isCompleted: true, completedOn: null, position: 0 }), children: [], linkedGoals: [] },
      ], page: 1, pageSize: 20, totalCount: 22, totalPages: 2,
    })
    const firstPage = { ...result([]), data: normalizeHabitQueryData(response.items, response, 'response') }
    const lastPage = { ...result([]), data: normalizeHabitQueryData(response.items.slice(-1), { ...response, page: 2 }, 'response') }
    mocks.query.mockImplementation((filters: HabitsFilter) => filters.page === 2 ? lastPage : firstPage)
    await mount(locale)
    await type('coders')
    const rows = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.role === 'button')
    const monthAgo = locale === 'en' ? 'Done 1 month ago' : 'Feito há 1 mês'
    expect(rows.map((row) => row.props.accessibilityLabel)).toEqual([
      expect.stringContaining('Weekly check coders board'), expect.stringContaining('Read coders'), expect.stringContaining('Skip coders'), expect.stringContaining('Profile linkedin'), expect.stringContaining('Older profile'),
    ])
    const header = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'header' && renderedText(node.props.children) === messages.charts.bar.completed)
    expect(header).toHaveLength(1)
    expect(header[0]!.props.numberOfLines).toBeUndefined()
    expect(header[0]!.props.ellipsizeMode).toBeUndefined()
    expect(horizontalBounds(header[0]!, 320)).toEqual(horizontalBounds(rows[0]!, 320))
    expect(StyleSheet.flatten(header[0]!.props.style)).toMatchObject({ fontSize: kitType.note.fontSize })
    expect(rows[3]!.props.accessibilityLabel).toContain(monthAgo)
    const statusLabel = rows[3]!.findAll((node) => String(node.type) === 'Text' && node.props.children === monthAgo)[0]!
    expect(StyleSheet.flatten(statusLabel.parent!.parent!.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })
    expect(statusLabel.props.numberOfLines).toBeUndefined()
    expect(statusLabel.props.ellipsizeMode).toBeUndefined()
    expect(rows[3]!.findAll((node) => node.type === HabitCheck && node.props.status === 'done')).toHaveLength(1)
    const check = rows[3]!.findAll((node) => node.type === HabitCheck)[0]!
    expect(check.findAll((node) => node.type === Check)[0]!.props.color).toBe(createTokensV2('orange', theme).bg)
    expect(StyleSheet.flatten(rows[3]!.props.style as StyleProp<ViewStyle>).minHeight).toBeGreaterThanOrEqual(44)
    expect(rows[2]!.props.accessibilityLabel).toContain(messages.habits.statusDot.skip)
    expect(rows[1]!.props.accessibilityLabel).toContain(locale === 'en' ? 'Done today' : 'Feito hoje')
    expect(rows[4]!.props.accessibilityLabel).toContain(messages.habits.statusDot.done)
    expect(rows[4]!.props.accessibilityLabel).not.toMatch(/month|mês/)
    await pressLabel(String(rows[3]!.props.accessibilityLabel))
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/profile')
    await pressText(messages.habits.search.next)
    expect(mocks.query).toHaveBeenLastCalledWith({ search: 'coders', page: 2, pageSize: 20 })
    const completedOnly = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.role === 'button')
    expect(completedOnly).toHaveLength(1)
    expect(text()).toContain(messages.charts.bar.completed)
    await pressLabel(String(completedOnly[0]!.props.accessibilityLabel))
    expect(mocks.push).toHaveBeenLastCalledWith('/habits/unknown')
  })

  it.each((['light', 'dark'] as const).flatMap((theme) => ['en', 'pt-BR'].map((locale) => ({ theme, locale }))))('keeps match text readable on resting and pressed rows in $theme in $locale', async ({ theme, locale }) => {
    mocks.theme = theme
    const messages = locale === 'en' ? en : ptBR
    const tokens = createTokensV2('orange', theme)
    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'walk', title: 'Walk', searchMatches: [{ field: 'title', value: null }] }),
      createMockHabit({ id: 'stretch', title: 'Stretch', searchMatches: [{ field: 'tag', value: 'walking' }] }),
    ]))
    await mount(locale)
    await type('walk')
    const rows = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.role === 'button')
    expect(rows).toHaveLength(2)
    for (const [index, row] of rows.entries()) {
      const label = index === 0 ? messages.habits.search.matchTitle : messages.habits.search.matchTag
      expectMatchContrast(row, label, index === 1, tokens)
    }
  })

  it('shows no loading indicator for an empty query, because the commands are the whole page', async () => {
    mocks.query.mockReturnValue(result([], true))
    await mount()
    await TestRenderer.act(() => { vi.advanceTimersByTime(301) })
    expect(tree.root.findAll((node) => node.type === Skeleton)).toHaveLength(0)
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'search-skeleton')).toHaveLength(0)
  })

  it('shows one loading indicator of three rows for a query that waits', async () => {
    mocks.query.mockReturnValue(result([], true))
    await mount()
    await TestRenderer.act(() => { (input().props.onChangeText as (value: string) => void)('walk') })
    await TestRenderer.act(() => { vi.advanceTimersByTime(301) })
    expect(tree.root.findAll((node) => node.type === Skeleton && node.props.grouped !== true)).toHaveLength(0)
    const waiting = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'search-skeleton')
    expect(waiting).toHaveLength(1)
    expect(text()).not.toContain('Searching')
    expect(waiting[0]!.props).toMatchObject({ accessible: true, accessibilityRole: 'progressbar', accessibilityLabel: 'Searching', accessibilityState: { busy: true }, accessibilityLiveRegion: 'polite' })
    const rows = waiting[0]!.findAll((node) => typeof node.type === 'string' && node.props.testID === 'search-skeleton-row')
    expect(rows).toHaveLength(3)
    for (const row of rows) {
      expect(StyleSheet.flatten(row.props.style)).toMatchObject({ minHeight: 56, gap: 12, flexDirection: 'row', alignItems: 'center' })
      expect(row.findAll((node) => node.type === Skeleton && node.props.grouped === true)).toHaveLength(2)
    }
    expect(tree.root.findAll((node) => String(node.type) === 'ActivityIndicator')).toHaveLength(0)
  })

  it('shows the initial for a habit without an emoji', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'walk', title: 'Walk', emoji: null })]))
    await mount()
    await type('walk')
    const resultRow = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === 'Open Walk')[0]!
    expect(tree.root.findAll((node) => String(node.type) === 'Pressable' && (node.props.accessibilityState as { expanded?: boolean } | undefined)?.expanded !== undefined)).toHaveLength(0)
    expect(resultRow.findAll((node) => String(node.type) === 'Text' && node.props.children === 'W')).toHaveLength(1)
    expect(resultRow.findAll((node) => node.type === Circle)).toHaveLength(0)
  })

  it.each([412, 1352].flatMap((width) => [1, 3].map((count) => ({ width, count }))))('aligns $count result rows with the field at $width', async ({ width, count }) => {
    mocks.query.mockReturnValue(result(Array.from({ length: count }, (_, index) => createMockHabit({ id: `walk-${index}`, title: `Walk ${index}`, searchMatches: [{ field: 'title', value: null }] }))))
    await mount()
    await type('walk')
    const bounds = horizontalBounds(input(), width)
    expect(bounds.left).toBeGreaterThanOrEqual(16)
    expect(bounds.right).toBeLessThanOrEqual(width - 16)
    const rows = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.role === 'button')
    expect(rows).toHaveLength(count)
    for (const row of rows) expect(horizontalBounds(row, width)).toEqual(bounds)
  })

  it('uses the check glyph for the log command', async () => {
    await mount()
    const command = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.findAll((child) => String(child.type) === 'Text' && child.props.children === 'Log a habit').length > 0)[0]!
    expect(command.findAll((node) => node.type === Check)).toHaveLength(1)
    const label = command.findAll((node) => String(node.type) === 'Text' && node.props.children === 'Log a habit')[0]!
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({ fontSize: 17 })
  })
  it('keeps the habit rows before the actions and the destinations', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ title: 'Plan a walk' })]))
    await mount()
    await type('a')
    const all = tree.root.findAll(() => true)
    const heading = (name: string) => all.findIndex((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'header' && renderedText(node.props.children) === name)
    const row = all.findIndex((node) => String(node.type) === 'Pressable' && node.props.role === 'button')
    expect(row).toBeGreaterThan(-1)
    expect(row).toBeLessThan(heading('Actions'))
    expect(heading('Actions')).toBeLessThan(heading('Go to'))
  })

  it.each(['en', 'pt-BR'])('shows all match kinds and navigates to the parent in %s', async (locale) => {
    mocks.query.mockReturnValue(result([
      createMockHabit({ id: 'title', title: 'Walk', searchMatches: [{ field: 'title', value: null }] }),
      createMockHabit({ id: 'description', title: 'Run', searchMatches: [{ field: 'description', value: null }] }),
      createMockHabit({ id: 'tag', title: 'Stretch', searchMatches: [{ field: 'tag', value: 'walking' }] }),
      createMockHabit({ id: 'parent', title: 'House routine', searchMatches: [{ field: 'child', value: 'Walk to the shop' }] }),
    ]))
    await mount(locale)
    await type('walk')
    expect(text()).toContain(locale === 'en' ? 'in the name' : 'no nome')
    expect(text()).toContain(locale === 'en' ? 'in the description' : 'na descrição')
    expect(text()).toContain('“walking”')
    expect(text()).toContain('“Walk to the shop”')
    expect(await announced()).toBe(locale === 'en' ? 'I found 4 habits.' : 'Achei 4 hábitos.')
    const expectedNames = locale === 'en'
      ? ['Open Walk in the name', 'Open Run in the description', 'Open Stretch in the tag “walking”', 'Open House routine inside “Walk to the shop”']
      : ['Abrir Walk no nome', 'Abrir Run na descrição', 'Abrir Stretch na tag “walking”', 'Abrir House routine dentro de “Walk to the shop”']
    const results = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.role === 'button')
    expect(results.map((node) => node.props.accessibilityLabel)).toEqual(expectedNames)
    await pressLabel(expectedNames[3]!)
    expect(mocks.push).toHaveBeenCalledWith('/habits/parent')
    expect(mocks.query).toHaveBeenCalledWith({ search: 'walk', page: 1, pageSize: 20 })
  })

  it('keeps the whole field when the keyboard shortens the page, because the results scroller gives way', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ title: 'Walk' })]))
    await mount()
    const scroller = tree.root.findAll((node) => String(node.type) === 'ScrollView')[0]!
    expect(StyleSheet.flatten(scroller.props.style)).toMatchObject({ flexGrow: 0, flexShrink: 1, maxHeight: '55%' })
    const field = input().parent!
    expect(StyleSheet.flatten(field.props.style as StyleProp<ViewStyle>).flexShrink ?? 0).toBe(0)
    expect(StyleSheet.flatten(input().props.style as StyleProp<ViewStyle>).minHeight).toBeGreaterThanOrEqual(44)
  })

  it('exposes no static selection or keyboard hints on the phone', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ title: 'Walk' })]))
    await mount()
    const selected = tree.root.findAll((node) => String(node.type) === 'Pressable' && (node.props.accessibilityState as { selected?: boolean } | undefined)?.selected === true)
    expect(selected).toHaveLength(0)
    expect(text()).not.toContain('↑↓')
    expect(text()).not.toContain('↵')
    expect(text()).not.toContain('Esc')
  })

  it.each([
    { locale: 'en', count: 1, expected: 'I found 1 habit.' },
    { locale: 'en', count: 4, expected: 'I found 4 habits.' },
    { locale: 'pt-BR', count: 1, expected: 'Achei 1 hábito.' },
    { locale: 'pt-BR', count: 4, expected: 'Achei 4 hábitos.' },
  ])('formats $count search results in $locale', async ({ locale, count, expected }) => {
    mocks.query.mockReturnValue(result(Array.from({ length: count }, (_, index) => createMockHabit({ id: `walk-${index}`, title: `Walk ${index + 1}` }))))
    await mount(locale)
    await type('walk')
    expect(await announced()).toBe(expected)
    expect(text()).not.toMatch(/[{}|]/)
    expect(tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.role === 'button')).toHaveLength(count)
  })

  it('quotes an empty query and carries it into the create form', async () => {
    await mount()
    await type('yoga')
    expect(await announced()).toBe('Nothing found for “yoga”')
    expect(text()).toContain('No habit with that name, that description or that tag.')
    await pressText('Create habit')
    expect(mocks.push).toHaveBeenCalledWith('/habits/new?title=yoga&from=%2Fsearch')
  })

  it('delays searching feedback while preserving editable input', async () => {
    mocks.query.mockReturnValue(result([], true))
    await mount()
    const waiting = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'search-skeleton')
    expect(waiting()).toHaveLength(0)
    await type('walk')
    expect(waiting()[0]!.props.accessibilityLabel).toBe('Searching')
    expect(input().props.value).toBe('walk')
    expect(input().props.editable).not.toBe(false)
    expect(text()).not.toContain('Nothing by that name.')
  })

  it('leaves a rejected log to the mutation error toast and lets the person retry', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title: 'Walk' })]))
    mocks.log.mockImplementation((_input, options: { onError?: (error: Error) => void }) => options.onError?.(new Error('Rejected')))
    await mount()
    await pressText('Log a habit')
    await pressLabel('Walk')
    expect(mocks.log).toHaveBeenCalledWith({ habitId: 'habit', intent: 'log' }, { onSuccess: expect.any(Function) })
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(mocks.back).not.toHaveBeenCalled()
    await pressLabel('Walk')
    expect(mocks.log).toHaveBeenCalledTimes(2)
  })

  it('leaves the reason of a rejected skip to the skip hook and lets the person retry', async () => {
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title: 'Walk' })]))
    mocks.skip.mockImplementation(() => Promise.reject(new Error('Rejected')))
    await mount()
    await pressText('Skip a habit')
    await pressLabel('Walk')
    expect(mocks.skip).toHaveBeenCalledOnce()
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(mocks.back).not.toHaveBeenCalled()
    expect(text()).not.toContain('Create habit')
    await pressLabel('Walk')
    expect(mocks.skip).toHaveBeenCalledTimes(2)
  })

  it.each(['log', 'skip'] as const)('discloses the full title on the %s page without mutating', async (page) => {
    const title = 'Walk ' + 'unbrokentoken'.repeat(8) + ' every morning'
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title, isOverdue: true })]))
    await mount()
    await pressText(page === 'log' ? 'Log a habit' : 'Skip a habit')
    await measureClampedPersonalText(tree.root, title)
    const disclosure = tree.root.findAll((node) => String(node.type) === 'Pressable' && (node.props.accessibilityState as { expanded?: boolean } | undefined)?.expanded === false)[0]!
    expect(disclosure.props.accessibilityLabel).toBe(en.common.showFullText.replace('{name}', title))
    await TestRenderer.act(() => { (disclosure.props.onPress as () => void)() })
    expect(disclosure.props.accessibilityState).toMatchObject({ expanded: true })
    expect(text()).toContain(title)
    expect(mocks.log).not.toHaveBeenCalled()
    expect(mocks.skip).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it.each(['log', 'skip'] as const)('opens the %s page, performs the selected action, and backs out first', async (page) => {
    mocks.skip.mockImplementation(() => new Promise<void>(() => {}))
    mocks.query.mockReturnValue(result([createMockHabit({ id: 'habit', title: 'Walk', isOverdue: true, searchMatches: [{ field: 'title', value: null }] })]))
    await mount()
    await pressText(page === 'log' ? 'Log a habit' : 'Skip a habit')
    expect(mocks[page]).not.toHaveBeenCalled()
    expect(text()).not.toContain('Create habit')
    await pressLabel('Walk')
    if (page === 'skip') expect(mocks.skip).toHaveBeenCalledWith({ habitId: 'habit', date: expect.any(String) })
    else expect(mocks.log).toHaveBeenCalledWith({ habitId: 'habit', intent: 'log' }, expect.objectContaining({ onSuccess: expect.any(Function) }))
    mocks.pending = true
    await type('walk')
    await pressLabel('Walk in the name')
    expect(mocks[page]).toHaveBeenCalledTimes(1)
    await TestRenderer.act(() => { expect(dismissTopOverlay('system-back')).toBe(true) })
    expect(text()).toContain('Create habit')
    expect(mocks.back).not.toHaveBeenCalled()
  })

  it.each([{ page: 'log', depth: 1 }, { page: 'skip', depth: 1 }, { page: 'log', depth: 2 }, { page: 'skip', depth: 2 }] as const)('targets the descendant on the $page page at depth $depth', async ({ page, depth }) => {
    mocks.query.mockReturnValue(descendantResult(depth))
    await mount()
    await pressText(page === 'log' ? 'Log a habit' : 'Skip a habit')
    await type('walk')
    expect(mocks.query).toHaveBeenLastCalledWith({ search: 'walk', page: 1, pageSize: 20 })
    const name = `Walk to the shop Part of ${depth === 1 ? 'House routine' : 'Errands'} in the name`
    const choices = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.role === 'button' && node.props.accessibilityLabel === name)
    const onPress = choices[0]!.props.onPress as () => void
    await TestRenderer.act(() => { onPress() })
    if (page === 'skip') expect(mocks.skip).toHaveBeenCalledWith({ habitId: 'child', date: expect.any(String) })
    else expect(mocks.log).toHaveBeenCalledWith({ habitId: 'child', intent: 'log' }, expect.objectContaining({ onSuccess: expect.any(Function) }))
    expect(choices).toHaveLength(1)
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it.each([1, 2])('opens the sub-habit that matches at depth %i, not its parent', async (depth) => {
    mocks.query.mockReturnValue(descendantResult(depth))
    await mount()
    await type('walk')
    await pressLabel(`Open Walk to the shop Part of ${depth === 1 ? 'House routine' : 'Errands'} in the name`)
    expect(mocks.push).toHaveBeenCalledWith('/habits/child')
    expect(text()).not.toContain('Open House routine')
  })

  it('shows a total no match on an empty action page', async () => {
    await mount()
    await pressText('Log a habit')
    await type('zzz')
    expect(text()).toContain('Nothing by that name.')
    expect(text()).not.toContain('Create habit')
  })

  it('pages past twenty and resets the page when the query changes', async () => {
    mocks.query.mockReturnValue(result(Array.from({ length: 20 }, (_, index) => createMockHabit({ id: String(index) }))))
    await mount()
    await pressText('Log a habit')
    await pressText('Next')
    expect(mocks.query).toHaveBeenLastCalledWith({ search: '', page: 2, pageSize: 20 })
    await type('walk')
    expect(mocks.query).toHaveBeenLastCalledWith({ search: 'walk', page: 1, pageSize: 20 })
  })

  it('does not offer another page when the last page contains twenty results', async () => {
    const response = result(Array.from({ length: 20 }, (_, index) => createMockHabit({ id: String(index) })))
    response.data.totalPages = 1
    mocks.query.mockReturnValue(response)
    await mount()
    await pressText('Log a habit')
    expect(text()).not.toContain('Next')
  })

  it('keeps the query and offers retry after a request fails', async () => {
    mocks.query.mockReturnValue(result([], false, true))
    await mount()
    await type('walk')
    await pressText('Try again')
    expect(mocks.retry).toHaveBeenCalled()
    expect(input().props.value).toBe('walk')
  })
})
