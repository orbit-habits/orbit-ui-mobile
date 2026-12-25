import { testI18n } from '@/__tests__/support/i18n'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Pressable, View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import {
  MoveParentDialog,
  type MoveParentOption,
} from '@/components/habit-list/move-parent-dialog'
import { __resetTestHostConfig, __setScrollToImpl, __setWindowDimensions } from '../../../test-mocks/react-native'
import { focusHost, withFocusProvenance } from '../../support/focus-provenance'
import { measureProfileRow } from '../../support/profile-row-geometry'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

const appearance = vi.hoisted((): { mode: 'dark' | 'light' } => ({ mode: 'dark' }))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({
    currentScheme: 'purple',
    currentTheme: appearance.mode,
  }),
}))

type RenderedNode = {
  type: unknown
  props: Record<string, unknown>
}

type RenderedTree = {
  update: ReturnType<typeof TestRenderer.create>['update']
  root: {
    findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[]
  }
  toJSON: () => unknown
}

function flattenRenderedText(node: unknown): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenRenderedText).join('')
  if (typeof node === 'object' && 'children' in node) {
    return flattenRenderedText((node).children)
  }
  return ''
}

function flattenInstanceText(node: unknown): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (typeof node === 'object' && 'props' in node && (node as { props: { importantForAccessibility?: string } }).props.importantForAccessibility === 'no-hide-descendants') return ''
  if (typeof node === 'object' && 'children' in node) {
    const children = (node as { children: unknown[] }).children
    return children.map(flattenInstanceText).join('')
  }
  return ''
}

const defaultOptions: MoveParentOption[] = [
  {
    id: null,
    label: 'Top level',
    emoji: null,
    depth: 0,
    childCount: 0,
    disabled: false,
    reason: null,
  },
  {
    id: 'blocked',
    label: 'Blocked branch',
    emoji: '🚫',
    depth: 1,
    childCount: 0,
    disabled: true,
    reason: 'Too deep',
  },
]

function makeOption(overrides: Partial<MoveParentOption>): MoveParentOption {
  return {
    id: 'option',
    label: 'Option',
    emoji: '⭐️',
    depth: 0,
    childCount: 0,
    disabled: false,
    reason: null,
    ...overrides,
  }
}

function renderDialog(
  overrides: Partial<Parameters<typeof MoveParentDialog>[0]> = {},
) {
  const props = {
    t: (key: string) => key,
    visible: true,
    isPending: false,
    movingHabitTitle: 'Exercise',
    movingHabitParentId: null,
    options: defaultOptions,
    selectedMoveParentId: null,
    canSubmit: true,
    onClose: vi.fn(),
    onConfirm: vi.fn(),
    onSelectOption: vi.fn(),
    ...overrides,
  }
  let tree: RenderedTree | undefined
  void TestRenderer.act(() => {
    tree = TestRenderer.create(
      withFocusProvenance(<MoveParentDialog {...props} />),
    )
  })
  if (!tree) throw new Error('Expected move-parent dialog to render')
  return { tree, props }
}

function findOptionRows(tree: RenderedTree): RenderedNode[] {
  return tree.root.findAll(
    (node) =>
      (node.type === Pressable || node.type === View) &&
      node.props.accessibilityRole === 'radio' &&
      typeof node.props.accessibilityState === 'object' &&
      node.props.accessibilityState !== null &&
      'checked' in (node.props.accessibilityState as Record<string, unknown>),
  )
}

const screenLabel = (tree: RenderedTree) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'flow-screen')[0]!.props.accessibilityLabel as string
const backButtons = (tree: RenderedTree) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'common.back')

function findSearchInputs(tree: RenderedTree): RenderedNode[] {
  return tree.root.findAll(
    (node) =>
      node.props.placeholder === 'habits.moveParent.searchPlaceholder' &&
      typeof node.props.onChangeText === 'function',
  )
}

describe('MoveParentDialog', () => {
  beforeEach(() => {
    __resetTestHostConfig()
  })

  it('presents as a full screen named for the move', () => {
    const { tree } = renderDialog()

    expect(screenLabel(tree)).toBe('habits.moveParent.title')
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'flow-screen')[0]!.props.accessibilityViewIsModal).toBe(true)
  })

  it('selects an option when its row is pressed and exposes disabled rows', () => {
    const { tree, props } = renderDialog({ selectedMoveParentId: 'elsewhere' })

    const rows = findOptionRows(tree)
    expect(rows.length).toBeGreaterThan(0)

    void TestRenderer.act(() => {
      ;(rows[0]!.props.onPress as () => void)()
    })
    expect(props.onSelectOption).toHaveBeenCalledWith(null)

    expect(
      rows.some(
        (row) =>
          (row.props.accessibilityState as { disabled?: boolean }).disabled ===
          true,
      ),
    ).toBe(true)
  })

  it('keeps Move on the page and Back in the top bar, never in the scrolling destinations', async () => {
    const { tree } = renderDialog()
    const destinations = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'move-parent-questions')[0]! as unknown as import('react-test-renderer').ReactTestInstance

    expect(backButtons(tree).length).toBeGreaterThan(0)
    expect(destinations.findAll((node) => node.props.accessibilityRole === 'button' && flattenInstanceText(node).includes('habits.moveParent.confirm'))).toHaveLength(0)
    expect(destinations.findAll((node) => node.props.accessibilityLabel === 'common.back')).toHaveLength(0)
    const disclosure = tree.root.findAll((node) => node.type === Pressable && node.props.accessibilityLabel === 'Blocked branch')[0]!
    await TestRenderer.act(() => { (disclosure.props.onPress as () => void)() })
    expect(disclosure.props.accessibilityState).toMatchObject({ expanded: true })
  })

  it('confirms the move from the footer pill', () => {
    const { tree, props } = renderDialog()

    expect(flattenRenderedText(tree.toJSON())).toContain(
      'habits.moveParent.confirm',
    )

    const footerPills = tree.root.findAll(
      (node) =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function' &&
        'busy' in
          ((node.props.accessibilityState as Record<string, unknown> | undefined) ??
            {}),
    )
    const confirmPill = footerPills.find((pill) =>
      flattenInstanceText(pill).includes('habits.moveParent.confirm'),
    )
    if (!confirmPill) throw new Error('Expected the confirm pill')

    void TestRenderer.act(() => {
      ;(confirmPill.props.onPress as () => void)()
    })
    expect(props.onConfirm).toHaveBeenCalled()
  })

  it('renders a selectable root row even with no destinations', () => {
    const { tree, props } = renderDialog({
      options: [makeOption({ id: null, label: 'Top level' })],
      selectedMoveParentId: 'elsewhere',
    })

    const rows = findOptionRows(tree)
    expect(rows.length).toBeGreaterThan(0)
    expect(flattenRenderedText(tree.toJSON())).not.toContain('habits.moveParent.noDestinations')

    void TestRenderer.act(() => {
      ;(rows[0]!.props.onPress as () => void)()
    })
    expect(props.onSelectOption).toHaveBeenCalledWith(null)
  })

  it('shows the child count for a habit with children', () => {
    const { tree } = renderDialog({
      options: [
        makeOption({ id: null, label: 'Top level' }),
        makeOption({ id: 'parent', label: 'Parent', childCount: 12 }),
      ],
    })

    expect(flattenRenderedText(tree.toJSON())).toContain('12')
  })

  it('reveals the search field only when destinations exceed eight', () => {
    const { tree: few } = renderDialog()
    expect(findSearchInputs(few)).toHaveLength(0)

    const manyOptions: MoveParentOption[] = [
      makeOption({ id: null, label: 'Top level' }),
      ...Array.from({ length: 9 }, (_, index) =>
        makeOption({ id: `d${index}`, label: `Zeta ${index}` }),
      ),
    ]
    const { tree: many } = renderDialog({ options: manyOptions })
    expect(findSearchInputs(many).length).toBeGreaterThan(0)
  })

  it('filters the tree by search while keeping the ancestor chain', () => {
    const options: MoveParentOption[] = [
      makeOption({ id: null, label: 'Top level' }),
      makeOption({ id: 'alpha', label: 'Alpha', depth: 0, childCount: 1 }),
      makeOption({ id: 'bravo', label: 'Bravo', depth: 1 }),
      ...Array.from({ length: 9 }, (_, index) =>
        makeOption({ id: `zeta${index}`, label: `Zeta ${index}` }),
      ),
    ]
    const { tree } = renderDialog({ options })

    const searchInput = findSearchInputs(tree)[0]
    if (!searchInput) throw new Error('Expected the search field')

    void TestRenderer.act(() => {
      ;(searchInput.props.onChangeText as (value: string) => void)('bravo')
    })

    const rendered = flattenRenderedText(tree.toJSON())
    expect(rendered).toContain('Alpha')
    expect(rendered).toContain('Bravo')
    expect(rendered).not.toContain('Zeta')
  })

  it('keeps native focus traversal in rendered order after filtered rows return', () => {
    const options: MoveParentOption[] = [
      makeOption({ id: null, label: 'Top level' }),
      ...Array.from({ length: 9 }, (_, index) =>
        makeOption({ id: `zeta${index}`, label: `Zeta ${index}` }),
      ),
    ]
    const { tree, props } = renderDialog({ options })
    const searchInput = findSearchInputs(tree)[0]
    if (!searchInput) throw new Error('Expected the search field')

    void TestRenderer.act(() => {
      ;(searchInput.props.onChangeText as (value: string) => void)('Zeta 5')
    })
    void TestRenderer.act(() => {
      ;(findSearchInputs(tree)[0]!.props.onChangeText as (value: string) => void)('')
    })
    const rows = findOptionRows(tree).filter(
      (row) => row.type === Pressable && flattenInstanceText(row).includes('Zeta'),
    )
    expect(rows.map(flattenInstanceText)).toEqual(
      Array.from({ length: 9 }, (_, index) => `Zeta ${index}`),
    )
    expect(rows.every((row) => row.props.focusable === true)).toBe(true)
    expect(rows.every((row) => row.props.onKeyDown === undefined)).toBe(true)
    const zetaFive = rows[5]
    if (!zetaFive) throw new Error('Expected Zeta 5')

    void TestRenderer.act(() => {
      ;(zetaFive.props.onPress as () => void)()
    })

    expect(props.onSelectOption).toHaveBeenLastCalledWith('zeta5')
  })

  it('keeps entry on the receiving destination without changing selection', () => {
    const options = [
      makeOption({ id: null, label: 'Top level' }),
      makeOption({ id: 'alpha', label: 'Alpha' }),
      makeOption({ id: 'bravo', label: 'Bravo' }),
    ]
    const { tree, props } = renderDialog({ options, selectedMoveParentId: null })
    const rows = findOptionRows(tree)

    void TestRenderer.act(() => {
      focusHost(tree, rows[1]!)
    })

    expect(props.onSelectOption).not.toHaveBeenCalled()
    expect((rows[0]!.props.accessibilityState as { checked: boolean }).checked).toBe(true)
    expect((rows[1]!.props.accessibilityState as { checked: boolean }).checked).toBe(false)
  })

  it('selects a destination when focus moves within the group', () => {
    const options = [
      makeOption({ id: null, label: 'Top level' }),
      makeOption({ id: 'alpha', label: 'Alpha' }),
      makeOption({ id: 'bravo', label: 'Bravo' }),
    ]
    const { tree, props } = renderDialog({ options, selectedMoveParentId: null })
    const rows = findOptionRows(tree)

    void TestRenderer.act(() => {
      focusHost(tree, rows[0]!)
      focusHost(tree, rows[1]!)
    })

    expect(props.onSelectOption).toHaveBeenCalledExactlyOnceWith('alpha')
  })

  it('keeps a disabled destination out of the focus order and out of selection', () => {
    const options = [
      makeOption({ id: null, label: 'Top level' }),
      makeOption({ id: 'alpha', label: 'Alpha', disabled: true, reason: 'Too deep' }),
      makeOption({ id: 'bravo', label: 'Bravo' }),
    ]
    const { tree, props } = renderDialog({ options, selectedMoveParentId: null })
    const [root, blocked, bravo] = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityRole === 'radio',
    )

    expect([root!.props.focusable, blocked!.props.focusable, bravo!.props.focusable])
      .toEqual([true, false, true])
    expect(blocked!.props.onPress).toBeUndefined()

    void TestRenderer.act(() => {
      focusHost(tree, root as never)
      focusHost(tree, bravo as never)
    })

    expect(props.onSelectOption).toHaveBeenCalledExactlyOnceWith('bravo')
  })

  it('leaves directional focus to the platform between Top level and the first destination', () => {
    const options = [
      makeOption({ id: null, label: 'Top level' }),
      makeOption({ id: 'alpha', label: 'Alpha' }),
    ]
    const { tree, props } = renderDialog({ options, selectedMoveParentId: null })
    const [root, firstDestination] = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityRole === 'radio',
    )

    expect([root!.props.focusable, firstDestination!.props.focusable]).toEqual([true, true])
    for (const direction of ['nextFocusDown', 'nextFocusLeft', 'nextFocusRight', 'nextFocusUp']) {
      expect(root!.props[direction]).toBeUndefined()
      expect(firstDestination!.props[direction]).toBeUndefined()
    }

    void TestRenderer.act(() => {
      focusHost(tree, root as never)
      focusHost(tree, firstDestination as never)
    })
    expect(props.onSelectOption).toHaveBeenCalledExactlyOnceWith('alpha')
  })

  it('locks the back button and keeps the Move label while pending', () => {
    const { tree: idle, props: idleProps } = renderDialog()
    void TestRenderer.act(() => { (backButtons(idle)[0]!.props.onPress as () => void)() })
    expect(idleProps.onClose).toHaveBeenCalledOnce()

    const { tree, props } = renderDialog({ isPending: true })
    void TestRenderer.act(() => { (backButtons(tree)[0]!.props.onPress as () => void)() })
    expect(props.onClose).not.toHaveBeenCalled()

    expect(flattenRenderedText(tree.toJSON())).toContain('habits.moveParent.confirm')
    expect(flattenRenderedText(tree.toJSON())).not.toContain('habits.moveParent.moving')

    const busyButtons = tree.root.findAll(
      (node) =>
        (node.props.accessibilityState as { busy?: boolean } | undefined)
          ?.busy === true,
    )
    expect(busyButtons.length).toBeGreaterThan(0)
  })
})


describe('move picker initial positioning', () => {
  beforeEach(() => __resetTestHostConfig())

  it.each([false, true])('scrolls once without animation after loading=%s and resets after search', async (loading) => {
    const scrollTo = vi.fn()
    __setScrollToImpl(scrollTo)
    const options = [makeOption({ id: null, label: 'Top level' }),
      ...Array.from({ length: 12 }, (_, index) => makeOption({ id: `p${index}`, label: `Parent ${index}` }))]
    const { tree, props } = renderDialog({ options: loading ? [] : options, movingHabitParentId: loading ? undefined : 'p9', inventoryState: loading ? 'loading' : undefined })
    if (loading) {
      expect(tree.root.findAll((node) => node.type === 'ScrollView' && node.props.testID === 'move-destinations-scroll')).toHaveLength(0)
      await TestRenderer.act(() => tree.update(<MoveParentDialog {...props} options={options} inventoryState={undefined} movingHabitParentId="p9" />))
    }
    const layouts = tree.root.findAll((node) => node.type === View && String(node.props.testID).startsWith('move-target-'))
    await TestRenderer.act(() => {
      layouts.forEach((row, index) => (row.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { y: index * 64 + 4, height: 60 } } }))
    })
    expect(scrollTo).not.toHaveBeenCalled()
    const scroll = tree.root.findAll((node) => node.type === 'ScrollView' && node.props.testID === 'move-destinations-scroll')[0]!
    expect(scroll.props.nestedScrollEnabled).toBe(true)
    const shown = () => StyleSheet.flatten(tree.root.findAll((node) => node.type === 'ScrollView' && node.props.testID === 'move-destinations-scroll')[0]!.props.style as StyleProp<ViewStyle>).opacity
    expect(shown()).toBe(0)
    await TestRenderer.act(() => {
      (scroll.props.onLayout as () => void)()
      expect(scrollTo).not.toHaveBeenCalled()
      ;(scroll.props.onContentSizeChange as () => void)()
    })
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 520, animated: false })
    expect(shown()).toBe(1)
    await TestRenderer.act(() => {
      (findSearchInputs(tree)[0]!.props.onChangeText as (query: string) => void)('Parent')
    })
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 0, animated: false })
  })

  it('opens root at zero and uses the plural title and inline error region', async () => {
    const scrollTo = vi.fn()
    __setScrollToImpl(scrollTo)
    const { tree } = renderDialog({ movingHabitParentId: null, movingHabitCount: 100, error: '2 habits did not move' })
    const scroll = tree.root.findAll((node) => node.type === 'ScrollView' && node.props.testID === 'move-destinations-scroll')[0]!
    await TestRenderer.act(() => { (scroll.props.onLayout as () => void)(); (scroll.props.onContentSizeChange as () => void)() })
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false })
    expect(flattenRenderedText(tree.toJSON())).not.toContain('habits.moveParent.descriptionMany')
    expect(flattenRenderedText(tree.toJSON())).toContain('2 habits did not move')
    expect(screenLabel(tree)).toBe('habits.moveParent.titleMany')
  })
})


describe('bulk move translated footer styles', () => {
  it.each([{ locale: 'en', messages: en, expected: 'Move 100 habits' },
    { locale: 'pt-BR', messages: ptBR, expected: 'Mover 100 hábitos' }])('keeps intrinsic pills for $locale with three digits', ({ locale, messages, expected }) => {
    const t = testI18n.getFixedT(locale)
    const { tree } = renderDialog({ t, movingHabitCount: 100 })
    expect(screenLabel(tree)).toBe(expected)
    const named = (name: string) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel === name || flattenInstanceText(node).includes(name)))
    expect(named(messages.common.back).length).toBeGreaterThan(0)
    expect(named(messages.habits.moveParent.confirm).length).toBeGreaterThan(0)
    expect(flattenRenderedText(tree.toJSON())).not.toContain(messages === en ? 'Choose where to place the selected habits' : 'Escolha onde colocar os hábitos selecionados')
  })
})

it.each([320, 412])('keeps the empty live region out of native picker spacing at %s', async (width) => {
  const { tree, props } = renderDialog({ movingHabitCount: 12 })
  type Host = Parameters<typeof measureProfileRow>[0]
  function findBody(host: Host): Host | undefined {
    if (host.props.testID === 'move-parent-questions') return host
    return host.children?.filter((child): child is Host => typeof child !== 'string')
      .map(findBody).find((child) => child !== undefined)
  }
  function contentGeometry() {
    const host = tree.toJSON() as Host
    const body = findBody(host)!
    const content = body
    return { content, measured: measureProfileRow(content, width - 48, 1) }
  }
  const before = contentGeometry()
  const withoutStatus = { ...before.content, children: before.content.children!.filter((child) =>
    typeof child === 'string' || !('accessibilityLiveRegion' in child.props)) }
  expect(before.measured.height).toBe(measureProfileRow(withoutStatus, width - 48, 1).height)
  const region = tree.root.findAll((node) => node.type === 'Text' && node.props.accessibilityLiveRegion === 'polite')[0]!
  await TestRenderer.act(() => {
    tree.update(withFocusProvenance(<MoveParentDialog {...props} error="Some habits did not move. Pick a place and try again." />))
  })
  expect(tree.root.findAll((node) => node.type === 'Text' && node.props.accessibilityLiveRegion === 'polite')[0]).toBe(region)
  const after = contentGeometry().measured
  const beforeRoot = before.measured.controls.find((control) => control.labels.includes('Top level'))!
  const afterRoot = after.controls.find((control) => control.labels.includes('Top level'))!
  expect(afterRoot.top).toBe(beforeRoot.top)
  expect(after.height).toBeGreaterThan(before.measured.height)
  expect(after.texts.some((text) => text.label === 'Some habits did not move. Pick a place and try again.')).toBe(true)
})


it('clears a picker search after successful confirmation before reopening', async () => {
  const { tree, props } = renderDialog({ options: Array.from({ length: 12 }, (_, index) => makeOption({ id: `p${index}`, label: `Parent ${index}` })),
    onConfirm: vi.fn().mockResolvedValue(true) })
  await TestRenderer.act(() => { (findSearchInputs(tree)[0]!.props.onChangeText as (query: string) => void)('Parent 1') })
  const confirm = tree.root.findAll((node) => node.props.accessibilityRole === 'button'
    && typeof node.props.onPress === 'function' && flattenInstanceText(node).includes('habits.moveParent.confirm')).at(-1)!
  await TestRenderer.act(async () => { (confirm.props.onPress as () => void)(); await Promise.resolve() })
  expect(props.onClose).toHaveBeenCalledOnce()
  expect(findSearchInputs(tree)[0]!.props.value).toBe('')
})
describe('editor parent picker boundaries', () => {
  it.each([
    { width: 320, fontScale: 1, locale: 'pt-BR', mode: 'dark' },
    { width: 320, fontScale: 2, locale: 'en', mode: 'light' },
    { width: 412, fontScale: 1, locale: 'en', mode: 'dark' },
    { width: 412, fontScale: 2, locale: 'pt-BR', mode: 'light' },
    { width: 1280, fontScale: 2, locale: 'en', mode: 'dark' },
  ] as const)('keeps full parent names and distinct selectable targets at $width $fontScale $locale $mode', async ({ width, fontScale, locale, mode }) => {
    const copy = locale === 'en' ? (await import('@orbit/shared/i18n/en.json')).default : (await import('@orbit/shared/i18n/pt-BR.json')).default
    appearance.mode = mode
    __setWindowDimensions({ width, height: 640, scale: 1, fontScale })
    const name = 'Um destino com nome completo para preservar toda a relação escolhida'
    const { tree, props } = renderDialog({ selectionOnly: true, movingHabitTitle: null, t: (key) => key === 'habits.moveParent.toRoot' ? copy.habits.moveParent.toRoot : key, options: [makeOption({ id: null, label: copy.habits.moveParent.toRoot }), makeOption({ id: 'destination', label: name })] })
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'button' && flattenInstanceText(node).includes('habits.moveParent.confirm'))).toHaveLength(0)
    const rows = findOptionRows(tree)
    expect(rows).toHaveLength(2)
    expect(rows[1]!.props.accessibilityLabel).toBe(name)
    for (const row of rows) {
      const style = typeof row.props.style === 'function' ? row.props.style({ pressed: false }) : row.props.style
      expect(StyleSheet.flatten(style as StyleProp<ViewStyle>).minHeight).toBeGreaterThanOrEqual(48)
    }
    await TestRenderer.act(() => { (rows[1]!.props.onPress as () => void)() })
    expect(props.onSelectOption).toHaveBeenCalledWith('destination')
    expect(props.onConfirm).not.toHaveBeenCalled()
    __resetTestHostConfig()
    appearance.mode = 'dark'
  })

  it.each(['loading', 'error'] as const)('retains the editor recovery boundary for %s inventory', (inventoryState) => {
    const onRetryInventory = vi.fn()
    const { tree, props } = renderDialog({ selectionOnly: true, inventoryState, onRetryInventory, options: [] })
    expect(findOptionRows(tree)).toEqual([])
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'button' && flattenInstanceText(node).includes('habits.moveParent.confirm'))).toHaveLength(0)
    if (inventoryState === 'error') expect(flattenRenderedText(tree.toJSON())).toContain('habits.loadError')
    else {
      expect(flattenRenderedText(tree.toJSON())).not.toContain('common.loading')
      const skeleton = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'skeleton-unit-settings')
      expect(skeleton).toHaveLength(1)
      expect(skeleton[0]!.props).toMatchObject({ accessibilityRole: 'progressbar', accessibilityLabel: 'common.loading', accessibilityState: { busy: true } })
      expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'settings-skeleton-row')).toHaveLength(3)
    }
    expect(props.onConfirm).not.toHaveBeenCalled()
  })
})

describe('a long list of destinations', () => {
  const places = (count: number) => Array.from({ length: count }, (_, index) => makeOption({ id: `place-${index}`, label: `Place ${index}` }))
  const drawnRows = (tree: RenderedTree) => findOptionRows(tree).length
  const scrollTo = (tree: RenderedTree, y: number, contentHeight: number) => {
    const list = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'move-destinations-scroll')[0]!
    void TestRenderer.act(() => { (list.props.onScroll as (event: unknown) => void)({ nativeEvent: { contentOffset: { y }, contentSize: { height: contentHeight }, layoutMeasurement: { height: 300 } } }) })
  }

  it('opens with the same rows for 40 destinations and for 1000, and draws more as a person nears the end', () => {
    const { tree } = renderDialog({ options: places(1000) })
    const opened = drawnRows(tree)
    expect(opened).toBe(drawnRows(renderDialog({ options: places(40) }).tree))
    scrollTo(tree, 0, 1200)
    expect(drawnRows(tree)).toBe(opened)
    scrollTo(tree, 900, 1200)
    expect(drawnRows(tree)).toBeGreaterThan(opened)
  })

  it('draws the parent that the habit has now, however deep it stands', () => {
    const { tree } = renderDialog({ options: places(100), movingHabitParentId: 'place-70' })
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'move-target-place-70')).toHaveLength(1)
  })
})
