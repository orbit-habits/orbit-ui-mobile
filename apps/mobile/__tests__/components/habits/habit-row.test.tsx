import { Profiler } from 'react'
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { neutralColors } from '@orbit/shared/theme'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import * as Menu from '@/components/ui/dropdown-menu'
import { Icon } from '@/components/ui/icon'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { StyleSheet } from 'react-native'
import { createTokensV2 } from '@/lib/theme'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import {
  __resetTestHostConfig,
  __setHostRefsNull,
  __setMeasureInWindowImpl,
} from '@/test-mocks/react-native'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

const TestRenderer = require('react-test-renderer')

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

vi.mock('@/hooks/use-time-format', () => ({
  useTimeFormat: () => ({ displayTime: (value: string) => value }),
}))

const themeMock = vi.hoisted((): { currentTheme: 'dark' | 'light' } => ({ currentTheme: 'dark' }))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'orange', currentTheme: themeMock.currentTheme }),
}))

vi.mock('@/lib/motion', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/motion')>(),
  getPrefersReducedMotion: () => Promise.resolve(true),
  usePrefersReducedMotion: () => true,
  useResolvedMotionPreset: () => ({
    enterDuration: 0,
    exitDuration: 0,
    scaleFrom: 0.96,
    scaleTo: 1,
    shift: 8,
  }),
  toAnimatedEasing: (value: unknown) => value,
}))

function collectStrings(node: unknown): string[] {
  if (node == null) return []
  if (typeof node === 'string') return [node]
  if (Array.isArray(node)) return node.flatMap(collectStrings)
  return collectStrings((node as { children?: unknown }).children)
}

function renderRowText(habit: ReturnType<typeof createMockHabit>): string[] {
  let tree: { toJSON: () => unknown }
  TestRenderer.act(() => {
    tree = TestRenderer.create(<HabitRow habit={habit} />)
  })
  return collectStrings(tree!.toJSON())
}

describe('HabitRow neutral metadata contrast (mobile)', () => {
  afterEach(() => { themeMock.currentTheme = 'dark' })

  const cases = [
    { label: 'parent count', parent: true, exceptional: false },
    { label: 'single time', parent: false, exceptional: false },
    { label: 'count with state words', parent: true, exceptional: true },
    { label: 'time with state words', parent: false, exceptional: true },
  ]
  const scenarios = (['dark', 'light'] as const).flatMap((mode) =>
    cases.flatMap((row) => ([0, 1] as const).map((depth) => ({ mode, ...row, depth }))),
  )

  it.each(scenarios)('$mode $label, depth=$depth clears the text floor', ({ mode, label, parent, exceptional, depth }) => {
    themeMock.currentTheme = mode
    const tokens = createTokensV2('orange', mode)
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow depth={depth} hasChildren={parent}
        childrenDone={parent ? 1 : 0} childrenTotal={parent ? 2 : 0}
        habit={createMockHabit({ title: label, dueTime: '21:00',
          isOverdue: exceptional, isBadHabit: exceptional, isLoggedInRange: exceptional })} />)
    })
    const body = renderer!.root.findAllByType('Pressable').find(
      (node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500,
    )
    const metadata = body.findAllByType('Text').find(
      (node: { children: unknown[] }) => node.children.includes(parent ? 'habits.rowProgress' : '21:00'),
    )
    expect(metadata).toBeDefined()
    const strip = body.findAllByType('View').find((node: { props: { testID?: string } }) => node.props.testID === 'habit-row-meta')!
    function assertStateWords(pressed: boolean, layers: string[]) {
      for (const [word, color] of [['habits.overdue', tokens.statusOverdueText], ['habits.statusDot.bad', tokens.fg2]]) {
        const stateWord = strip.findAllByType('Text').find(
          (node: { children: unknown[] }) => node.children.includes(word),
        )
        const foreground = StyleSheet.flatten(stateWord.props.style).color
        expect(foreground).toBe(color)
        expect(contrastOnSurface(foreground, layers)).toBeGreaterThanOrEqual(4.5)
      }
    }
    for (const pressed of [false, true, false]) {
      TestRenderer.act(() => pressed ? body.props.onPressIn() : body.props.onPressOut())
      const card = renderer!.root.findByProps({ testID: 'habit-row' })
      const layers = [tokens.bg, StyleSheet.flatten(card.props.style).backgroundColor, StyleSheet.flatten(body.props.style).backgroundColor].filter((fill): fill is string => Boolean(fill) && fill !== 'transparent')
      const foreground = StyleSheet.flatten(metadata.props.style).color
      expect(foreground).toBe(pressed ? tokens.fg2 : tokens.fg3)
      expect(contrastOnSurface(foreground, layers), `${label}, pressed=${pressed}`).toBeGreaterThanOrEqual(4.5)
      if (pressed && mode === 'dark') {
        expect(contrastOnSurface(tokens.fg3, layers)).toBeCloseTo(4.756, 3)
      }
      for (const separator of strip.findAllByType('Text').filter(
        (node: { children: unknown[] }) => node.children.includes('·'),
      )) {
        expect(StyleSheet.flatten(separator.props.style).color).toBe(pressed ? tokens.fg2 : tokens.fg3)
        expect(contrastOnSurface(StyleSheet.flatten(separator.props.style).color, layers)).toBeGreaterThanOrEqual(4.5)
      }
      if (exceptional) assertStateWords(pressed, layers)
    }
    TestRenderer.act(() => renderer.unmount())
  })
})

describe('HabitRow press timing (mobile)', () => {
  const tokens = createTokensV2('orange', 'dark')
  const baseHabit = createMockHabit({ title: 'Read', description: 'Ten pages', emoji: null, checklistItems: [{ text: 'Page', isChecked: true }] })

  it.each([
    { name: 'resting', habit: baseHabit, props: {}, restFill: 'transparent', restTitle: tokens.fg1, litTitle: tokens.fg1 },
    { name: 'selected', habit: baseHabit, props: { isSelectMode: true, isSelected: true }, restFill: 'transparent', restTitle: tokens.fg1, litTitle: tokens.fg1 },
    { name: 'logged parent', habit: { ...baseHabit, hasSubHabits: true, isLoggedInRange: true }, props: { hasChildren: true, childrenTotal: 2 }, restFill: 'transparent', restTitle: tokens.fg3, litTitle: tokens.fg2 },
  ])('lights a $name row on press in and clears it on press out with no React render', ({ habit, props, restFill, restTitle, litTitle }) => {
    let renders = 0
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<Profiler id="row" onRender={() => { renders += 1 }}><HabitRow habit={habit} {...props} /></Profiler>) })
    const hosts = (match: (hostProps: Record<string, unknown>) => boolean) =>
      tree.root.findAll((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && match(node.props))
    const styleOf = (testID: string) => StyleSheet.flatten(hosts((hostProps) => hostProps.testID === testID)[0].props.style)
    const textColor = (content: string) => StyleSheet.flatten(hosts((hostProps) => hostProps.children === content)[0].props.style).color
    const paint = () => [styleOf('habit-row').backgroundColor, textColor('Read'), textColor('Ten pages'), textColor('1/1')]
    const rest = [restFill, restTitle, tokens.fg3, tokens.fg3]
    const lit = [tokens.bgHover, litTitle, tokens.fg2, tokens.fg2]
    const body = hosts((hostProps) => hostProps.delayLongPress === 500)[0]
    const mounted = renders
    TestRenderer.act(() => body.props.onPressIn())
    const pressed = paint()
    TestRenderer.act(() => body.props.onPressOut())
    expect(renders - mounted).toBe(0)
    expect(pressed).toEqual(lit)
    expect(paint()).toEqual(rest)
    TestRenderer.act(() => tree.unmount())
  })
})

describe('HabitRow canonical content (mobile)', () => {
  it('keeps time and actual checklist counts without routine frequency text', () => {
    const timed = renderRowText(createMockHabit({ dueTime: '21:00' }))
    expect(timed).toContain('21:00')
    expect(timed.some((text) => text.includes('habits.frequency'))).toBe(false)
    const untimed = renderRowText(createMockHabit({ checklistItems: [{ text: 'One', isChecked: true }] }))
    expect(untimed.some((text) => text.includes('habits.frequency'))).toBe(false)
    expect(untimed).toContain('1/1')
  })

  it('shows child progress instead of the parent schedule', () => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitRow habit={createMockHabit({ dueTime: '21:00' })}
        hasChildren childrenDone={1} childrenTotal={2} />)
    })
    const text = collectStrings(tree!.toJSON())
    expect(text).toContain('habits.rowProgress')
    expect(text).not.toContain('21:00')
  })

  it.each([
    { label: 'ordinary', isOverdue: false, isBadHabit: false, isCompleted: false, isLoggedInRange: false,
      words: [], state: 'empty' },
    { label: 'overdue', isOverdue: true, isBadHabit: false, isCompleted: false, isLoggedInRange: false,
      words: ['habits.overdue'], state: 'overdue' },
    { label: 'completed slip', isOverdue: false, isBadHabit: true, isCompleted: true, isLoggedInRange: false,
      words: ['habits.statusDot.bad'], state: 'bad' },
    { label: 'recorded slip', isOverdue: true, isBadHabit: true, isCompleted: false, isLoggedInRange: true,
      words: ['habits.overdue', 'habits.statusDot.bad'], state: 'bad' },
    { label: 'unrecorded bad habit', isOverdue: false, isBadHabit: true, isCompleted: false, isLoggedInRange: false,
      words: [], state: 'empty' },
    { label: 'completed overdue habit', isOverdue: true, isBadHabit: false, isCompleted: true, isLoggedInRange: false,
      words: [], state: 'done' },
  ])('renders parent progress with applicable state words for $label', ({ label, words, state, ...flags }) => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitRow habit={createMockHabit({ title: label,
        dueTime: '21:00', hasSubHabits: true, ...flags })}
        hasChildren childrenDone={1} childrenTotal={2} />)
    })
    const text = collectStrings(tree!.toJSON())
    expect(text.filter((part) => part.startsWith('habits.rowProgress') || words.includes(part)))
      .toEqual(['habits.rowProgress', ...words])
    for (const word of ['habits.overdue', 'habits.statusDot.bad']) {
      if (!words.includes(word)) expect(text).not.toContain(word)
    }
    expect(text).not.toContain('21:00')
    const body = tree!.root.findAllByType('Pressable').find(
      (node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500,
    )
    const supplementaryWords = state === 'bad' && flags.isOverdue ? ['habits.overdue'] : []
    const logged = flags.isCompleted || flags.isLoggedInRange
    const status = flags.isBadHabit && !logged ? [] : [`habits.statusDot.${state}`]
    const action = flags.isBadHabit ? (logged ? 'actions.undoSlip' : 'actions.logSlip') : (logged ? 'actions.unlog' : 'logHabit')
    expect(body.props.accessibilityLabel).toBe(
      [label, ...status, 'habits.rowProgress', ...supplementaryWords].join(', '),
    )
    expect(body.props.accessibilityHint).toBeUndefined()
    expect(tree!.root.findAllByType('Pressable').some(
      (node: { props: Record<string, unknown> }) =>
        node.props.accessibilityLabel === [...status, `habits.${action}: ${label}`, '1/2'].join(', '),
    )).toBe(true)
    TestRenderer.act(() => tree.unmount())
  })

  it.each([false, true])('uses the empty track for a parent and renders none in selection mode, selection mode %s', (isSelectMode) => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitRow habit={createMockHabit()} hasChildren
        childrenDone={1} childrenTotal={2} isSelectMode={isSelectMode} />)
    })
    if (isSelectMode) {
      expect(tree!.root.findAllByProps({ testID: 'habit-check' })).toHaveLength(0)
      return
    }
    const check = tree!.root.findByProps({ testID: 'habit-check' })
    expect(StyleSheet.flatten(check.props.style).borderColor).toBe(createTokensV2('purple', 'dark').trackEmpty)
  })

  it('shows a one-day habit row without an internal type label', () => {
    const texts = renderRowText(createMockHabit({ title: 'Pay bill', frequencyUnit: null, frequencyQuantity: null, dueTime: '08:00' }))
    expect(texts).toContain('Pay bill')
    expect(texts).toContain('08:00')
    expect(texts).not.toContain('habits.oneTimeTask')
  })

  it.each([false, true])('does not reserve a disclosure gutter on a leaf, selecting=%s', (isSelectMode) => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Leaf' })} structuralColumn isSelectMode={isSelectMode} />)
    })
    const row = renderer!.root.findByProps({ testID: 'habit-row' })
    const body = row.findAllByType('Pressable').find((node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500)
    expect(body).toBeDefined()
    expect(row.findAllByProps({ accessibilityLabel: 'common.expand' })).toHaveLength(0)
    TestRenderer.act(() => renderer.unmount())
  })

  it('applies the child leading inset once, outside the row and the body', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Child' })} depth={1} />)
    })
    const row = renderer!.root.findByProps({ testID: 'habit-row' })
    const body = row.findAll((node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500)[0]
    let inset: { props: { style?: unknown }; parent: unknown } | null = row.parent
    while (inset && (StyleSheet.flatten(inset.props.style as never) as { paddingLeft?: number } | undefined)?.paddingLeft === undefined) inset = inset.parent as typeof inset
    expect((StyleSheet.flatten(inset?.props.style as never) as { paddingLeft?: number }).paddingLeft).toBe(16)
    expect((StyleSheet.flatten(row.props.style) as { paddingLeft?: number }).paddingLeft ?? 0).toBe(0)
    expect((StyleSheet.flatten(body.props.style) as { paddingLeft?: number }).paddingLeft ?? 0).toBe(0)
  })

  it('keeps separate selection and structural columns with a neutral checkbox', () => {
    const onToggleExpand = vi.fn()
    const onToggleSelection = vi.fn()
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Parent' })}
        structuralColumn isSelectMode isSelected hasChildren isExpanded childrenDone={1} childrenTotal={2}
        actions={{ onToggleExpand, onToggleSelection }} />)
    })
    const row = renderer!.root.findByProps({ testID: 'habit-row' })
    const body = row.findAll((node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500)[0]
    const selection = row.findByProps({ accessibilityRole: 'checkbox' })
    expect(selection.props.accessibilityState).toMatchObject({ checked: true })
    const disclosure = row.findByProps({ accessibilityLabel: 'common.collapse' })
    expect(disclosure.props.accessibilityState).toMatchObject({ expanded: true })
    expect(body.props.delayLongPress).toBe(500)
    const box = selection.findAll((node: { type: unknown; props: { style?: unknown } }) => typeof node.type === 'string' && (StyleSheet.flatten(node.props.style as never) as { width?: number } | undefined)?.width === 24)[0]
    expect(StyleSheet.flatten(box.props.style).backgroundColor).toBe(createTokensV2('purple', 'dark').statusDone)
    expect(createTokensV2('purple', 'dark').statusDone).toBe(createTokensV2('purple', 'dark').fg1)
    TestRenderer.act(() => disclosure.props.onPress())
    expect(onToggleExpand).toHaveBeenCalledOnce()
    expect(onToggleSelection).not.toHaveBeenCalled()
    expect(renderer!.root.findAllByProps({ accessibilityLabel: 'habits.statusDot.empty, 1/2' })).toHaveLength(0)
    expect(renderer!.root.findAllByProps({ testID: 'habit-check' })).toHaveLength(0)
    expect(renderer!.root.findAll((node: { props: { accessibilityLabel?: string; accessibilityRole?: string } }) =>
      node.props.accessibilityLabel?.startsWith('habits.statusDot.empty') && node.props.accessibilityRole === 'button')).toHaveLength(0)
  })

  it('keeps selection without a status glyph or a leaf gutter', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Leaf' })} structuralColumn isSelectMode />)
    })
    const row = renderer!.root.findByProps({ testID: 'habit-row' })
    const body = row.findAll((node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500)[0]
    const selection = row.findByProps({ accessibilityRole: 'checkbox' })
    expect(selection.props.accessibilityState).toMatchObject({ checked: false })
    expect(row.findAllByProps({ testID: 'habit-check' })).toHaveLength(0)
    expect(row.findAllByProps({ accessibilityLabel: 'common.expand' })).toHaveLength(0)
    expect(body.props.delayLongPress).toBe(500)
    expect(renderer!.root.findAllByProps({ testID: 'habit-check' })).toHaveLength(0)
  })
  it('restores descriptions while omitting retired tags from the canonical row', () => {
    const texts = renderRowText(
      createMockHabit({
        title: 'Read',
        description: 'A long preview',
        tags: [
          { id: '1', name: 'Learning', color: '#7c3aed' },
          { id: '2', name: 'Evening', color: '#10b981' },
        ],
      }),
    )

    expect(texts).toContain('Read')
    expect(texts).toContain('A long preview')
    expect(texts).not.toContain('Learning')
    expect(texts).not.toContain('Evening')
  })

  it.each([
    { depth: 0, color: createTokensV2('purple', 'dark').fg1 },
    { depth: 1, color: createTokensV2('purple', 'dark').fg2 },
  ] as const)('makes a done title quiet and strikes it out at depth $depth', ({ depth, color }) => {
    const styles: Record<string, unknown>[] = []
    for (const isCompleted of [false, true]) {
      let renderer: ReturnType<typeof TestRenderer.create>
      TestRenderer.act(() => {
        renderer = TestRenderer.create(
          <HabitRow habit={createMockHabit({ title: 'Read', isCompleted })} depth={depth} />,
        )
      })
      const title = renderer!.root.findAllByType('Text').find(
        (node: { children: unknown[] }) => node.children.includes('Read'),
      )
      expect(title).toBeDefined()
      styles.push(StyleSheet.flatten(title!.props.style) as Record<string, unknown>)
      TestRenderer.act(() => renderer.unmount())
    }
    expect(styles[0]).toMatchObject({ color })
    expect(styles[1]).toMatchObject({ color: createTokensV2('purple', 'dark').fg3, textDecorationLine: 'line-through' })
    expect(styles[0]?.textDecorationLine).not.toBe('line-through')
  })

  it.each([
    { name: 'a sub-habit', depth: 1, isSelectMode: false },
    { name: 'a row of a selection', depth: 0, isSelectMode: true },
    { name: 'a sub-habit of a selection', depth: 1, isSelectMode: true },
  ])('is at least 50 high for $name', ({ depth, isSelectMode }) => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Read' })} depth={depth} isSelectMode={isSelectMode} />) })
    expect(StyleSheet.flatten(renderer!.root.findByProps({ testID: 'habit-row' }).props.style).minHeight).toBeGreaterThanOrEqual(50)
    TestRenderer.act(() => renderer.unmount())
  })
})

describe('HabitRow status control names (mobile)', () => {
  it('updates the body metadata while its title and primary state stay the same', () => {
    const onDetail = vi.fn()
    const habit = createMockHabit({ title: 'Evening routine', isBadHabit: true, isLoggedInRange: true })
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={habit} actions={{ onDetail }} />)
    })
    const body = () => renderer!.root.findAllByType('Pressable').find(
      (node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500,
    )
    expect(body().props.accessibilityLabel).toBe('Evening routine, habits.statusDot.bad')
    TestRenderer.act(() => {
      renderer.update(<HabitRow habit={{ ...habit, isOverdue: true }} hasChildren
        childrenDone={1} childrenTotal={2} actions={{ onDetail }} />)
    })
    expect(body().props.accessibilityLabel).toBe(
      'Evening routine, habits.statusDot.bad, habits.rowProgress, habits.overdue',
    )
    TestRenderer.act(() => body().props.onPress())
    expect(onDetail).toHaveBeenCalledOnce()
    TestRenderer.act(() => renderer.unmount())
  })

  it('includes a single row time range and keeps its future hint separate', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Read',
        dueTime: '08:00', dueEndTime: '09:00', dueDate: '2026-09-15' })} />)
    })
    const body = renderer!.root.findAllByType('Pressable').find(
      (node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500,
    )
    expect(body.props.accessibilityLabel).toBe('Read, habits.statusDot.empty, 08:00 - 09:00')
    expect(body.props.accessibilityHint).toBe('habits.schedule.dueInDays')
    TestRenderer.act(() => renderer.unmount())
  })

  it('reports the row overflow menu state through open and close', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Read' })} actions={{ onLongPressCard: vi.fn(), onEdit: vi.fn() }} />)
    })
    const button = () => renderer!.root.findAll((node: { props: { accessibilityLabel?: string } }) =>
      node.props.accessibilityLabel === 'habits.actions.more')[0]
    expect(button().props.accessibilityState).toMatchObject({ expanded: false })
    TestRenderer.act(() => button().props.onPress())
    expect(button().props.accessibilityState).toMatchObject({ expanded: true })
    TestRenderer.act(() => renderer!.root.findByType(Menu.Root).props.onOpenChange(false))
    expect(button().props.accessibilityState).toMatchObject({ expanded: false })
  })
  it('announces why child completion is unavailable while keeping its body openable', () => {
    const onDetail = vi.fn()
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow habit={createMockHabit({ title: 'Read' })} completionReadOnly completionStatusUnavailable
          completionReason="We could not load this day's habits."
          actions={{ onLongPressCard: vi.fn(), onDetail }} />,
      )
    })

    const ring = renderer!.root.findAll(
      (node: { props: Record<string, unknown> }) =>
        node.props.accessibilityHint === "We could not load this day's habits." &&
        node.props.accessibilityRole === 'button',
    )[0]
    expect(ring.props.accessibilityState).toEqual({ disabled: true })
    expect(ring.props.accessibilityLabel).toBe('habits.logHabit: Read')
    const unavailableDot = renderer!.root.findByProps({ testID: 'unavailable-status-dot' })
    expect(StyleSheet.flatten(unavailableDot.props.style)).toMatchObject({
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: neutralColors.dark.bgWell,
    })
    expect(renderer!.root.findAllByProps({ testID: 'habit-check' })).toHaveLength(0)
    const body = renderer!.root.findAll(
      (node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500,
    )[0]
    expect(body.props.accessibilityLabel).toBe('Read')
    TestRenderer.act(() => body.props.onPress())
    expect(onDetail).toHaveBeenCalledOnce()
    TestRenderer.act(() => {
      renderer!.update(<HabitRow habit={createMockHabit({ title: 'Read' })} actions={{ onLongPressCard: vi.fn(), onDetail }} />)
    })
    expect(renderer!.root.findAllByProps({ testID: 'habit-check' }).length).toBeGreaterThan(0)
    expect(renderer!.root.findAllByProps({ testID: 'unavailable-status-dot' })).toHaveLength(0)
  })

  it('paints the body hit area and ring independently', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow
          habit={createMockHabit({ title: 'Meditate' })}
          structuralColumn
          hasChildren
          childrenDone={0}
          childrenTotal={1}
          actions={{ onLongPressCard: vi.fn(), onLog: vi.fn() }}
        />,
      )
    })

    const body = renderer!.root.findAll(
      (node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500,
    )[0]
    const ring = renderer!.root.findAllByType('Pressable').find(
      (node: { props: Record<string, unknown> }) =>
        node.props.accessibilityLabel === 'habits.statusDot.empty, habits.logHabit: Meditate, 0/1',
    )!

    TestRenderer.act(() => body.props.onPressIn())
    const pressedCard = StyleSheet.flatten(
      renderer!.root.findByProps({ testID: 'habit-row' }).props.style,
    ) as Record<string, unknown>
    const restingRing = StyleSheet.flatten(ring.props.style) as Record<string, unknown>
    expect(pressedCard.backgroundColor).toBe('rgba(250,250,250,0.13)')
    expect(pressedCard.borderWidth ?? 0).toBe(0)
    const outline = renderer!.root.findByProps({ testID: 'habit-row-outline' })
    expect(StyleSheet.flatten(outline.props.style)).toMatchObject({ position: 'absolute', borderWidth: 0, borderColor: 'rgba(255,255,255,0.16)' })
    expect(StyleSheet.flatten(body.props.style)).toMatchObject({ borderRadius: 20 })
    expect(StyleSheet.flatten(body.props.style).backgroundColor).toBeUndefined()
    expect(restingRing.backgroundColor).toBeUndefined()

    TestRenderer.act(() => body.props.onPressOut())
    const restingCard = StyleSheet.flatten(
      renderer!.root.findByProps({ testID: 'habit-row' }).props.style,
    ) as Record<string, unknown>
    TestRenderer.act(() => ring.props.onPressIn())
    const pressedRing = StyleSheet.flatten(ring.props.style) as Record<string, unknown>
    expect(restingCard.backgroundColor).toBe('transparent')
    expect(pressedRing.backgroundColor).toBeUndefined()
    const fill = () => StyleSheet.flatten(renderer!.root.findByProps({ testID: 'habit-check' }).props.style)
    expect(fill()).toMatchObject({ width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(250,250,250,0.13)' })
    TestRenderer.act(() => ring.props.onPressOut())
    expect(fill().backgroundColor).toBe('transparent')
  })

  it('presses the disclosure control without painting the card', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow
          habit={createMockHabit({ title: 'Meditate' })}
          structuralColumn
          hasChildren
          actions={{ onLongPressCard: vi.fn(), onToggleExpand: vi.fn() }}
        />,
      )
    })

    const disclosure = renderer!.root.findByProps({ accessibilityLabel: 'common.expand' })
    const pressedDisclosure = StyleSheet.flatten(
      disclosure.props.style({ pressed: true }),
    ) as Record<string, unknown>
    const restingCard = StyleSheet.flatten(
      renderer!.root.findByProps({ testID: 'habit-row' }).props.style,
    ) as Record<string, unknown>

    expect(pressedDisclosure.backgroundColor).toBe('rgba(250,250,250,0.13)')
    expect(restingCard.backgroundColor).toBe('transparent')
  })

  it('keeps the selection control unchecked and the card unpainted', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow
          habit={createMockHabit({ title: 'Meditate' })}
          structuralColumn
          isSelectMode
          actions={{ onLongPressCard: vi.fn(), onToggleSelection: vi.fn() }}
        />,
      )
    })

    const selection = renderer!.root.findByProps({ accessibilityRole: 'checkbox' })
    expect(selection.props.accessibilityState).toMatchObject({ checked: false })
    const restingCard = StyleSheet.flatten(
      renderer!.root.findByProps({ testID: 'habit-row' }).props.style,
    ) as Record<string, unknown>

    expect(restingCard.backgroundColor).toBe('transparent')
  })

  it('uses a 500 ms still hold for selection', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow
          habit={createMockHabit({ title: 'Meditate' })}
          actions={{ onLongPressCard: vi.fn() }}
        />,
      )
    })

    const body = renderer!.root.findAll(
      (node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500,
    )[0]
    expect(body).toBeDefined()
  })

  it('announces the habit name with the state and log action', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow habit={createMockHabit({ title: 'Meditate' })} />,
      )
    })

    expect(
      renderer!.root.findByProps({
        accessibilityLabel: 'habits.statusDot.empty, habits.logHabit: Meditate',
      }),
    ).toBeDefined()
  })

  it('announces parent progress and the parent action', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow
          habit={createMockHabit({ title: 'Morning routine' })}
          hasChildren
          childrenDone={1}
          childrenTotal={2}
        />,
      )
    })

    expect(
      renderer!.root.findByProps({
        accessibilityLabel:
          'habits.statusDot.empty, habits.logHabit: Morning routine, 1/2',
      }),
    ).toBeDefined()
  })

  it('logs a parent with open children directly from its ring', () => {
    const onLog = vi.fn()
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow
          habit={createMockHabit({ title: 'Morning routine' })}
          hasChildren
          childrenDone={1}
          childrenTotal={2}
          actions={{ onLongPressCard: vi.fn(), onLog }}
        />,
      )
    })

    const ring = renderer!.root.findByProps({
      accessibilityLabel: 'habits.statusDot.empty, habits.logHabit: Morning routine, 1/2',
    })
    TestRenderer.act(() => ring.props.onPress())
    expect(onLog).toHaveBeenCalledOnce()
  })
})

function renderRowWithMenu() {
  let renderer: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => {
    renderer = TestRenderer.create(
      <HabitRow
        habit={createMockHabit({ title: 'Read' })}
        actions={{ onLongPressCard: vi.fn(), onEdit: vi.fn() }}
      />,
    )
  })
  return renderer!
}

function pressMoreButton(renderer: ReturnType<typeof TestRenderer.create>) {
  const moreButton = renderer.root.findAll(
    (node: { props: Record<string, unknown> }) =>
      node.props.accessibilityLabel === 'habits.actions.more',
  )[0]
  TestRenderer.act(() => {
    ;(moreButton.props.onPress as () => void)()
  })
}

describe('HabitRow menu (mobile)', () => {
  afterEach(() => {
    __resetTestHostConfig()
  })

  it('matches the drawn menu for an overdue parent on a free plan', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Walk', isOverdue: true, hasSubHabits: true })}
        hasChildren actions={{ onLongPressCard: vi.fn(), onAddSubHabit: vi.fn(), onMoveParent: vi.fn(),
          onSkip: vi.fn(), onReschedule: vi.fn(), onEdit: vi.fn(), onDuplicate: vi.fn(),
          onEnterSelectMode: vi.fn(), onDrillInto: vi.fn(), onDelete: vi.fn() }} />)
    })
    const menu = renderer!.root.findByType(Menu.Content)
    expect(menu.props.title).toBe('Walk')
    expect(menu.props.items.map((item: { label: string }) => item.label)).toEqual([
      'common.edit', 'habits.actions.skip', 'habits.actions.rescheduleAstra',
      'habits.actions.addSubHabit', 'habits.actions.moveUnder', 'habits.actions.duplicate',
      'common.select', 'habits.actions.openSubHabits', 'habits.actions.delete',
    ])
    expect(menu.props.items.map((item: { icon?: string }) => item.icon)).toEqual([
      'pencil', 'player-skip-forward', 'calendar-event', 'subtask', 'arrows-move',
      'copy', 'checkbox', 'list-tree', 'trash',
    ])
    expect(menu.props.items[3].badge).toBeUndefined()
    expect(menu.props.items[8].destructive).toBe(true)
    pressMoreButton(renderer)
    const icons = renderer!.root.findAllByType(Icon)
    expect(icons.map((icon: { props: { name: string } }) => icon.props.name)).toEqual([
      'pencil', 'player-skip-forward', 'calendar-event', 'subtask', 'arrows-move',
      'copy', 'checkbox', 'list-tree', 'trash',
    ])
    expect(icons.every((icon: { props: { size: number; strokeWidth: number } }) =>
      icon.props.size === 20 && icon.props.strokeWidth === 2)).toBe(true)
    const items = renderer!.root.findAll((node: import('react-test-renderer').ReactTestInstance) => typeof node.type === 'string' && node.props.accessibilityRole === 'menuitem')
    expect(items).toHaveLength(9)
    expect(items[2]!.findAll((node: import('react-test-renderer').ReactTestInstance) => String(node.type) === 'Text').map((node: import('react-test-renderer').ReactTestInstance) => node.props.children)).toEqual(['habits.actions.rescheduleAstra'])
    expect(items[2]!.findAllByType(Icon)).toHaveLength(1)
    expect(icons[8].props.color).toBe(createTokensV2('purple', 'dark').statusBad)
  })

  it('omits the child actions when their row conditions do not apply, and offers Reschedule on a row that is not done', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Read' })}
        actions={{ onLongPressCard: vi.fn(), onAddSubHabit: vi.fn(), onReschedule: vi.fn(), onDrillInto: vi.fn(), onEnterSelectMode: vi.fn() }} />)
    })
    const menu = renderer!.root.findByType(Menu.Content)
    expect(menu.props.items.map((item: { id: string }) => item.id)).toEqual(['reschedule', 'add', 'select'])
    expect(menu.props.items[1].badge).toBeUndefined()
    expect(menu.props.title).toBe('Read')
  })

  it('keeps drill navigation when stored children are filtered out of the visible row', () => {
    const onDrillInto = vi.fn()
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow habit={createMockHabit({ title: 'Morning routine', hasSubHabits: true })}
          hasChildren={false} actions={{ onLongPressCard: vi.fn(), onDrillInto }} />,
      )
    })

    const menu = renderer!.root.findByType(Menu.Content)
    expect(menu.props.items.map((item: { id: string }) => item.id)).toContain('drill')
    TestRenderer.act(() => menu.props.onSelect('drill'))
    expect(onDrillInto).toHaveBeenCalledOnce()
  })

  it('removes the menu while selecting rows', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<HabitRow habit={createMockHabit({ title: 'Walk' })} isSelectMode
        actions={{ onLongPressCard: vi.fn(), onEnterSelectMode: vi.fn(), onEdit: vi.fn() }} />)
    })
    expect(renderer!.root.findByType(Menu.Root).props.open).toBe(false)
    expect(renderer!.root.findAllByProps({ accessibilityLabel: 'habits.actions.more' })).toHaveLength(0)
  })

  it('keeps only the second row menu open when another row opens', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<>
        <HabitRow habit={createMockHabit({ id: 'first', title: 'Meditate' })} actions={{ onLongPressCard: vi.fn(), onEdit: vi.fn() }} />
        <HabitRow habit={createMockHabit({ id: 'second', title: 'Run' })} actions={{ onLongPressCard: vi.fn(), onDelete: vi.fn() }} />
      </>)
    })

    const triggers = renderer!.root.findAllByType('Pressable').filter(
      (node: { props: Record<string, unknown> }) => node.props.accessibilityLabel === 'habits.actions.more',
    )
    TestRenderer.act(() => (triggers[0]!.props.onPress as () => void)())
    expect(collectStrings(renderer!.toJSON())).toContain('common.edit')

    TestRenderer.act(() => (triggers[1]!.props.onPress as () => void)())
    expect(collectStrings(renderer!.toJSON())).toContain('habits.actions.delete')
    expect(collectStrings(renderer!.toJSON())).not.toContain('common.edit')
  })

  it('opens the menu even when measureInWindow never invokes its callback', () => {
    __setMeasureInWindowImpl(() => {})
    const renderer = renderRowWithMenu()

    pressMoreButton(renderer)

    expect(collectStrings(renderer.toJSON())).toContain('common.edit')
  })

  it('opens the menu even when the anchor ref is null', () => {
    __setHostRefsNull(true)
    const renderer = renderRowWithMenu()

    pressMoreButton(renderer)

    expect(collectStrings(renderer.toJSON())).toContain('common.edit')
  })

  it('keeps a future row and its menu live while withholding completion actions', () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
    const onDetail = vi.fn()
    const onLog = vi.fn()
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(
        <HabitRow
          habit={createMockHabit({ title: 'Future habit', frequencyUnit: 'Day' })}
          selectedDate={tomorrow}
          actions={{ onLongPressCard: vi.fn(), onDetail, onLog, onSkip: vi.fn(), onEdit: vi.fn() }}
        />,
      )
    })

    const body = renderer!.root.findAll(
      (node: { props: Record<string, unknown> }) => node.props.delayLongPress === 500,
    )[0]!
    const ring = renderer!.root.findByProps({
      accessibilityLabel: 'habits.statusDot.empty, habits.logHabit: Future habit',
    })
    const rowStyle = StyleSheet.flatten(
      renderer!.root.findByProps({ testID: 'habit-row' }).props.style,
    )

    expect(body.props.disabled).not.toBe(true)
    expect(ring.props.disabled).toBe(true)
    expect(rowStyle.opacity).not.toBe(0.5)
    TestRenderer.act(() => body.props.onPress())
    expect(onDetail).toHaveBeenCalledOnce()

    pressMoreButton(renderer)
    const text = collectStrings(renderer.toJSON())
    expect(text).toContain('common.edit')
    expect(text).not.toContain('habits.actions.skip')
    expect(onLog).not.toHaveBeenCalled()
  })
})


describe('offline row presentation', () => {
  it('keeps the logged row identical while recovery notices exist', () => {
    const habit = createMockHabit({ title: 'Walk', isCompleted: true })
    let tree: { toJSON: () => unknown; update: (element: React.ReactNode) => void; unmount: () => void }
    TestRenderer.act(() => { tree = TestRenderer.create(<HabitRow habit={habit} />) })
    const onlineRow = JSON.stringify(tree!.toJSON())
    TestRenderer.act(() => {
      useOfflineSyncStore.setState({ drops: [{ id: 'lost-log', type: 'logHabit', lastError: '500', mutation: {
        id: 'lost-log', type: 'logHabit', timestamp: 1, retries: 3, maxRetries: 3,
        endpoint: '/api/habits/walk/log', method: 'POST', payload: null,
      } }] })
      tree.update(<HabitRow habit={habit} />)
    })
    expect(JSON.stringify(tree!.toJSON())).toBe(onlineRow)
    TestRenderer.act(() => { tree.unmount(); useOfflineSyncStore.setState({ drops: [] }) })
  })
})
