import { Profiler } from 'react'
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { Resvg } from '@resvg/resvg-js'
import { __setWindowDimensions } from '../../../test-mocks/react-native'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { formatLocaleDayMonth } from '@orbit/shared/utils'
import { MoreVertical, Checkbox, ChevronsDown, ChevronsUp, Eye, EyeOff, RefreshCw } from '@/components/ui/icons'
import { Icon } from '@/components/ui/icon'
import * as Menu from '@/components/ui/dropdown-menu'
import { Shell412 } from '@/components/shell/shell-412'
import { TodayDateControl } from '@/components/today/today-date-control'
import { measureInteractionFills } from '@/__tests__/support/interaction-fill-geometry'
import { pressableStyle } from '@/__tests__/support/press-feedback'

const TestRenderer = require('react-test-renderer')

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      let value: unknown = ptBr
      for (const segment of key.split('.')) {
        if (typeof value !== 'object' || value === null) return key
        value = (value as Record<string, unknown>)[segment]
      }
      return typeof value === 'string' ? value : key
    },
    i18n: { language: 'pt-BR' },
  }),
}))

const callbacks = {
  onToggleSelect: vi.fn(),
  onToggleCollapse: vi.fn(),
  onRefresh: vi.fn(),
  onToggleCompleted: vi.fn(),
  onGoToPreviousDay: vi.fn(),
  onGoToToday: vi.fn(),
  onGoToNextDay: vi.fn(),
}

const props = {
  menuHeading: 'Options',
  shortDayName: 'Wed',
  dayName: 'Wednesday',
  numericDate: '08/04/2026',
  isTodaySelected: false,
  nextDisabled: false,
  previousLabel: 'Previous day',
  goToTodayLabel: 'Go to today',
  nextLabel: 'Next day',
  moreLabel: 'List options',
  searchLabel: 'Search',
  onSearch: vi.fn(),
  selectLabel: 'Select',
  collapseLabel: 'Collapse all',
  allCollapsed: false,
  refreshLabel: 'Refresh',
  completedLabel: 'Show completed',
  showCompleted: false,
  isFetching: false,
  ...callbacks,
}


function renderControl(overrides: Partial<typeof props> = {}) {
  let renderer: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => {
    renderer = TestRenderer.create(<TodayDateControl {...props} {...overrides} />)
  })
  return renderer!
}

function measuredTextWidth(text: string, family: string, size: number, fontFile: string): number {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="100"><text x="0" y="40" font-family="${family}" font-size="${size}">${text}</text></svg>`
  const bounds = new Resvg(svg, { font: { fontFiles: [fontFile], loadSystemFonts: false } }).getBBox()
  if (!bounds) throw new Error(`No glyph bounds for ${text}`)
  return Math.ceil(bounds.x + bounds.width + 8)
}

function button(renderer: ReturnType<typeof TestRenderer.create>, label: string) {
  return renderer.root.findAllByType(Pressable).find(
    (candidate: { props: Record<string, unknown> }) =>
      candidate.props.accessibilityLabel === label || candidate.props.children === label,
  )
}

function group(node: { parent: any }) {
  let parent = node.parent
  while (parent && parent.type !== View) parent = parent.parent
  return parent
}

describe('Today date control feedback (mobile)', () => {
  it.each([false, true])('returns through the centred label only when away from today, today=%s', (isTodaySelected) => {
    const onGoToToday = vi.fn()
    const renderer = renderControl({ isTodaySelected, onGoToToday })
    const row = renderer.root.findByProps({ testID: 'today-date-row' })
    const label = row.findAllByType(Pressable).find((node: { props: Record<string, unknown> }) =>
      String(node.props.accessibilityLabel).includes(props.numericDate))
    expect(label, 'the date label is the return control').toBeDefined()
    expect(label!.props.accessibilityRole).toBe('button')
    expect(label!.props.accessibilityState).toEqual({ disabled: isTodaySelected })
    expect(String(label!.props.accessibilityLabel)).toContain(props.dayName)
    if (!isTodaySelected) expect(label!.props.accessibilityLabel).toContain(props.goToTodayLabel)
    const style = pressableStyle(label, false)
    expect(style.minHeight).toBeGreaterThanOrEqual(48)
    expect(style.minWidth).toBeGreaterThanOrEqual(48)
    TestRenderer.act(() => label!.props.onPress())
    expect(onGoToToday).toHaveBeenCalledTimes(isTodaySelected ? 0 : 1)
    const header = renderer.root.findByProps({ testID: 'today-header-actions' })
    expect(header.findAllByType(Pressable).some((node: { props: Record<string, unknown> }) =>
      String(node.props.accessibilityLabel).includes(props.goToTodayLabel))).toBe(false)
    TestRenderer.act(() => renderer.unmount())
  })

  it.each([false, true])('keeps one focus indicator and available hover feedback, today=%s', (isTodaySelected) => {
    const renderer = renderControl({ isTodaySelected })
    const date = renderer.root.findByProps({ testID: 'today-date-row' }).findAllByType(Pressable).find(
      (node: { props: Record<string, unknown> }) => String(node.props.accessibilityLabel).includes(props.numericDate),
    )!
    TestRenderer.act(() => date.props.onHoverIn())
    expect(pressableStyle(date, false).backgroundColor ?? 'transparent').toBe(isTodaySelected ? 'transparent' : 'rgba(250,250,250,0.13)')
    TestRenderer.act(() => date.props.onFocus({ target: 1, currentTarget: 1 }))
    const indicators = () => date.findAllByType(View).filter((node: { props: Record<string, unknown> }) =>
      StyleSheet.flatten<ViewStyle | undefined>(node.props.style as ViewStyle | undefined)?.outlineWidth === 2)
    expect(indicators()).toHaveLength(1)
    TestRenderer.act(() => date.props.onBlur({ target: 1, currentTarget: 1 }))
    expect(indicators()).toHaveLength(0)
    TestRenderer.act(() => renderer.unmount())
  })

  it.each([393, 1280].flatMap((width) => [false, true].map((isTodaySelected) => ({ width, isTodaySelected }))))(
    'hugs the date text with its pressed fill at $width dp, today=$isTodaySelected', ({ width, isTodaySelected }) => {
      __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
      const renderer = renderControl({ dayName: 'Amanhã', numericDate: '25 de outubro', isTodaySelected })
      try {
        const date = renderer.root.findAll((node: { type: unknown; props: Record<string, unknown> }) =>
          node.type === 'Pressable' && String(node.props.accessibilityLabel).includes('25 de outubro'))[0]!
        TestRenderer.act(() => date.props.onPressIn())
        type Host = Parameters<typeof measureInteractionFills>[0]
        const row = (renderer.toJSON() as Host[]).find((host) => host.props.testID === 'today-date-row')!
        const parts = measureInteractionFills(row, width - 32, true)
        const fill = parts.find((part) => part.host.type === 'Pressable' && part.host.props.accessibilityLabel?.includes('25 de outubro'))!
        const text = parts.filter((part) => part.host.type === 'Text' && part.ancestors.includes(fill.slot))
        expect(fill.width, 'the pressed target hugs its text and inline padding').toBeLessThanOrEqual(Math.max(...text.map((part) => part.width)) + 16 + 1)
        expect(fill.height).toBeGreaterThanOrEqual(48)
        expect(fill.style.borderRadius).toBe(12)
        expect(fill.style.backgroundColor).toBe(isTodaySelected ? undefined : 'rgba(250,250,250,0.13)')
        expect(Math.abs((fill.left + fill.right) / 2 - (width - 32) / 2)).toBeLessThanOrEqual(1)
        const arrows = parts.filter((part) => part.host.type === 'Pressable' && part.slot !== fill.slot)
        expect(arrows[0]!.left).toBe(0)
        expect(arrows[1]!.right).toBe(width - 32)
        expect(fill.left - arrows[0]!.right).toBeGreaterThanOrEqual(12)
        expect(arrows[1]!.left - fill.right).toBeGreaterThanOrEqual(12)
        for (const line of text) {
          expect(line.left - fill.left).toBeGreaterThanOrEqual(8)
          expect(fill.right - line.right).toBeGreaterThanOrEqual(8)
        }
      } finally {
        TestRenderer.act(() => renderer.unmount())
        __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
      }
    },
  )

  it.each([412, 1024, 1280])('opens search from the native header at %i dp', (width) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    props.onSearch.mockClear()

    const renderer = renderControl()
    const search = button(renderer, 'Search')
    if (!search) throw new Error('Search control did not render')
    TestRenderer.act(() => search.props.onPress())
    expect(props.onSearch).toHaveBeenCalledOnce()
    TestRenderer.act(() => renderer.unmount())
    __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
  })
  it('keeps the full date accessible without truncating its labels', () => {
    const renderer = renderControl()
    const date = renderer.root.find((node: { type: unknown; props: Record<string, unknown> }) => node.type === Pressable && node.props.accessibilityLabel === 'Wednesday, 08/04/2026, Go to today')
    const labels = date.findAll((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && (node.props.children === 'Wednesday' || node.props.children === '08/04/2026'))
    expect(labels).toHaveLength(2)
    for (const label of labels) expect(label.props.numberOfLines).toBeUndefined()
  })
  it('gives the arrows, date label, and menu control pressed feedback', () => {
    const renderer = renderControl()

    for (const label of ['Previous day', 'Next day', 'List options', 'Wednesday, 08/04/2026, Go to today']) {
      const control = button(renderer, label)
      if (!control) throw new Error(`${label} control did not render`)
      const idle = pressableStyle(control, false)
      const pressed = pressableStyle(control, true)
      expect(idle.backgroundColor ?? 'transparent').toBe('transparent')
      expect(pressed.backgroundColor).toBe('rgba(250,250,250,0.13)')
    }

    const today = button(renderer, 'Wednesday, 08/04/2026, Go to today')
    if (!today) throw new Error('Today control did not render')
    const next = button(renderer, 'Next day')
    expect(group(next).findAllByType(Pressable)).toContain(today)
    TestRenderer.act(() => today.props.onPress())
    expect(callbacks.onGoToToday).toHaveBeenCalledOnce()
  })

  it('uses the list options glyph and title', () => {
    const renderer = renderControl()
    const control = button(renderer, 'List options')
    if (!control) throw new Error('List options control did not render')
    expect(control.findAllByType(MoreVertical)).toHaveLength(1)
    TestRenderer.act(() => control.props.onPress())
    const menu = renderer.root.findByType(Menu.Content)
    expect(menu.props.title).toBe('List options')
    expect(renderer.root.findByType(Menu.Root).props.open).toBe(true)
  })

  it('renders the Portuguese list options labels and glyphs in both list states', () => {
    const labels = ptBr.habits
    expect([labels.collapseAll, labels.expandAll]).toEqual(['Recolher tudo', 'Expandir tudo'])
    const controlProps = {
      moreLabel: labels.listOptions,
      menuHeading: ptBr.common.options,
      selectLabel: ptBr.common.select,
      collapseLabel: labels.collapseAll,
      refreshLabel: labels.refresh,
      completedLabel: labels.showCompleted,
    }
    const renderer = renderControl(controlProps)
    const control = button(renderer, labels.listOptions)
    if (!control) throw new Error('List options control did not render')
    TestRenderer.act(() => control.props.onPress())
    const menu = renderer.root.findByType(Menu.Content)
    expect(menu.props.title).toBe(ptBr.habits.listOptions)
    expect(renderer.root.findByType(Menu.Root).props.open).toBe(true)
    expect(menu.props.items.map(({ label, icon }: { label: string; icon?: string }) => [label, icon])).toEqual([
      [ptBr.common.select, 'checkbox'],
      [labels.collapseAll, 'chevrons-up'],
      [labels.refresh, 'refresh'],
      [labels.showCompleted, 'eye'],
      [ptBr.habits.frequencyFilter, 'adjustments-horizontal'],
    ])
    TestRenderer.act(() => renderer.update(<TodayDateControl {...props} {...controlProps} allCollapsed showCompleted collapseLabel={labels.expandAll} completedLabel={labels.hideCompleted} />))
    expect(renderer.root.findByType(Menu.Content).props.items.map(({ label, icon }: { label: string; icon?: string }) => [label, icon])).toEqual([
      [ptBr.common.select, 'checkbox'],
      [labels.expandAll, 'chevrons-down'],
      [labels.refresh, 'refresh'],
      [labels.hideCompleted, 'eye-off'],
      [ptBr.habits.frequencyFilter, 'adjustments-horizontal'],
    ])
    for (const [name, Glyph] of [
      ['checkbox', Checkbox],
      ['chevrons-up', ChevronsUp],
      ['chevrons-down', ChevronsDown],
      ['refresh', RefreshCw],
      ['eye', Eye],
      ['eye-off', EyeOff],
    ] as const) {
      let glyphRenderer: ReturnType<typeof TestRenderer.create>
      TestRenderer.act(() => { glyphRenderer = TestRenderer.create(<Icon name={name} />) })
      expect(glyphRenderer!.root.findAllByType(Glyph)).toHaveLength(1)
    }
  })

  it('uses display type and centred alignment for the date', () => {
    const renderer = renderControl()
    const date = renderer.root.find((node: { type: unknown; props: Record<string, unknown> }) => node.type === Pressable && node.props.accessibilityLabel === 'Wednesday, 08/04/2026, Go to today')
    expect(pressableStyle(date, false)).toHaveProperty('alignItems', 'center')
    const row = renderer.root.findByProps({ testID: 'today-date-row' })
    expect(StyleSheet.flatten(row.props.style).flexWrap).toBeUndefined()
    const day = date.findAllByType(Text)[0]
    expect(StyleSheet.flatten(day.props.style)).toMatchObject({ fontFamily: 'SpaceGrotesk_500Medium', fontSize: 22 })
  })

  it.each([1, 2].flatMap((fontScale) => [320, 384, 412].map((width) => ({ fontScale, width }))))('centres the date between edge controls at $width dp and $fontScale text scale', ({ fontScale, width }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale })
    const numericDate = fontScale === 1 ? formatLocaleDayMonth('2026-09-30', 'pt-BR') : '8 abr.'
    const renderer = renderControl({ dayName: 'Quarta-feira', shortDayName: 'Qua.', numericDate })
    const date = renderer.root.find((node: { type: unknown; props: Record<string, unknown> }) => node.type === Pressable && node.props.accessibilityLabel === `Quarta-feira, ${numericDate}, Go to today`)
    type Host = Parameters<typeof measureInteractionFills>[0]
    const row = (renderer.toJSON() as Host[]).find((host) => host.props.testID === 'today-date-row')!
    const rowWidth = width - 32
    try {
      const parts = measureInteractionFills(row, rowWidth, false, fontScale)
      const title = parts.find((part) => part.host.type === 'Pressable' && part.host.props.accessibilityLabel?.includes(numericDate))!
      const arrows = parts.filter((part) => part.host.type === 'Pressable' && part.slot !== title.slot)
      for (const bounds of [title, ...arrows]) {
        expect(bounds.top).toBeGreaterThanOrEqual(4)
        expect(bounds.left).toBeGreaterThanOrEqual(0)
        expect(bounds.right).toBeLessThanOrEqual(rowWidth)
      }
      expect(arrows[0]!.left).toBe(0)
      expect(arrows[1]!.right).toBe(rowWidth)
      expect(Math.abs((title.left + title.right) / 2 - rowWidth / 2)).toBeLessThanOrEqual(1)
      const text = parts.filter((part) => part.host.type === 'Text' && part.ancestors.includes(title.slot))
      for (const line of text) {
        expect(line.left - title.left).toBeGreaterThanOrEqual(8)
        expect(title.right - line.right).toBeGreaterThanOrEqual(8)
      }
      for (const label of date.findAllByType(Text)) {
        expect(StyleSheet.flatten(label.props.style).textAlign).toBe('center')
      }
      const header = renderer.root.find((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && node.props.testID === 'today-header-actions')
      expect(StyleSheet.flatten(header.props.style)).toMatchObject({ minHeight: 72, paddingBottom: 24, gap: 8, flexWrap: 'wrap' })
      const cluster = group(button(renderer, 'Search'))
      expect(StyleSheet.flatten(cluster.props.style)).toMatchObject({ flexDirection: 'row', gap: 8, flexShrink: 0 })
      expect(3 * 48 + 2 * 8).toBeLessThanOrEqual(rowWidth)
    } finally {
      TestRenderer.act(() => renderer.unmount())
      __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
    }
  })

  it('does not paint or invoke the disabled forward control', () => {
    let renderer: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<TodayDateControl {...props} nextDisabled />)
    })
    const next = button(renderer, 'Next day')
    if (!next) throw new Error('Next day control did not render')
    expect(pressableStyle(next, true).backgroundColor ?? 'transparent').toBe('transparent')
    expect(next.props.disabled).toBe(true)
  })
})

vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))
vi.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }))

it('separates the header actions from the grouped date arrows', () => {
  const renderer = renderControl()
  const previous = button(renderer, 'Previous day')!
  const search = button(renderer, 'Search')!
  expect(group(previous)).not.toBe(group(search))
  expect(group(previous).findAllByType(Pressable)).toHaveLength(3)
  expect(renderer.root.findAllByType(Pressable).filter((node: { props: Record<string, unknown> }) => node.props.accessibilityLabel === ptBr.notifications.bell)).toHaveLength(1)
})

it('pins one header in the owning shell and clears it when Hoje loses focus', () => {
  let renderer: ReturnType<typeof TestRenderer.create>
  const shell = (active: boolean) => <Shell412 tabBar={<Text>Tabs</Text>}><TodayDateControl {...props} headerActive={active} /></Shell412>
  TestRenderer.act(() => { renderer = TestRenderer.create(shell(true)) })
  const header = renderer!.root.findAll((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && node.props.testID === 'shell-header')[0]
  const scroller = renderer!.root.findAll((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && node.props.testID === 'shell-scroller')[0]
  expect(header.findAllByType(Pressable).some((node: { props: Record<string, unknown> }) => node.props.accessibilityLabel === 'Search')).toBe(true)
  expect(scroller.findAllByType(Pressable).some((node: { props: Record<string, unknown> }) => node.props.accessibilityLabel === 'Search')).toBe(false)
  expect(scroller.findAllByType(Pressable).some((node: { props: Record<string, unknown> }) => node.props.accessibilityLabel === 'Next day')).toBe(true)
  TestRenderer.act(() => renderer!.update(shell(false)))
  expect(renderer!.root.findAll((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && node.props.testID === 'shell-header')).toHaveLength(0)
  TestRenderer.act(() => renderer!.unmount())
})

it('drops the pinned header in the render where the route leaves Hoje, before Hoje reports that it lost focus', () => {
  let renderer: ReturnType<typeof TestRenderer.create>
  const shell = (headerSlot: boolean) => <Shell412 headerSlot={headerSlot} tabBar={<Text>Tabs</Text>}><TodayDateControl {...props} headerActive /></Shell412>
  const headers = () => renderer!.root.findAll((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && node.props.testID === 'shell-header')
  TestRenderer.act(() => { renderer = TestRenderer.create(shell(true)) })
  expect(headers()).toHaveLength(1)
  TestRenderer.act(() => renderer!.update(shell(false)))
  expect(headers()).toHaveLength(0)
  TestRenderer.act(() => renderer!.update(shell(true)))
  expect(headers()).toHaveLength(1)
  TestRenderer.act(() => renderer!.unmount())
})

it.each([false, true])('keeps the open Portuguese menu labels inside 320 dp at 200 percent, completed=%s', (showCompleted) => {
  __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale: 2 })
  const renderer = renderControl({ moreLabel: ptBr.habits.listOptions, menuHeading: ptBr.common.options, selectLabel: ptBr.common.select,
    collapseLabel: ptBr.habits.collapseAll, refreshLabel: ptBr.habits.refresh,
    completedLabel: showCompleted ? ptBr.habits.hideCompletedMenu : ptBr.habits.showCompletedMenu, showCompleted })
  try {
    TestRenderer.act(() => button(renderer, ptBr.habits.listOptions)!.props.onPress())
    const menu = renderer.root.findByType(Menu.Content)
    expect(measuredTextWidth(menu.props.shortTitle, 'Geist', 44,
      require.resolve('@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf'))).toBeLessThanOrEqual(320 - 2 * 24 - 16 - 48)
    for (const item of menu.props.items) {
      const text = renderer.root.findAllByType(Text).find((node: { props: Record<string, unknown> }) => node.props.children === item.label)!
      const fontSize = StyleSheet.flatten(text.props.style).fontSize
      expect(text.props.numberOfLines).toBeUndefined()
      for (const word of item.label.split(' ')) {
        const measured = measuredTextWidth(word, 'Geist', fontSize * 2,
          require.resolve('@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf'))
        expect(measured).toBeLessThanOrEqual(320 - 2 * 24 - 2 * 12 - 20 - 12)
      }
    }
  } finally {
    TestRenderer.act(() => renderer.unmount())
    __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
  }
})

it('renders nothing on press in and press out of the previous day button and the other Today controls, and still lights the date', () => {
  let renders = 0
  let renderer!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { renderer = TestRenderer.create(<Profiler id="today" onRender={() => { renders += 1 }}><TodayDateControl {...props} /></Profiler>) })
  const host = (label: string) => renderer.root.find((node: { type: unknown; props: Record<string, unknown> }) =>
    node.type === 'Pressable' && node.props.accessibilityLabel === label)
  const numericColor = () => StyleSheet.flatten(host('Wednesday, 08/04/2026, Go to today').findAll((node: { type: unknown; props: Record<string, unknown> }) =>
    typeof node.type === 'string' && node.props.children === props.numericDate)[0].props.style).color
  const restColor = numericColor()
  for (const label of ['Previous day', 'Next day', 'Search', 'List options', 'Wednesday, 08/04/2026, Go to today']) {
    const before = renders
    TestRenderer.act(() => host(label).props.onPressIn())
    if (label.startsWith('Wednesday')) expect(numericColor()).not.toBe(restColor)
    TestRenderer.act(() => host(label).props.onPressOut())
    expect(renders - before, `renders of ${label}`).toBe(0)
  }
  expect(numericColor()).toBe(restColor)
  TestRenderer.act(() => renderer.unmount())
})
