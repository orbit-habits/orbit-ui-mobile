import * as ReactNative from 'react-native'
import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PromptSheet } from '@/components/ui/prompt-sheet'
import { useSheetHost } from '@/components/ui/sheet'
import { renderedText } from '../../support/react-test-renderer'
import { press, renderNavigation } from './navigation-render'

vi.unmock('@/components/ui/sheet')
const safeArea = vi.hoisted(() => ({ top: 0, bottom: 0 }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ ...safeArea, left: 0, right: 0 }),
}))
vi.mock('@lodev09/react-native-true-sheet', async () => import('@/__tests__/support/native-sheet-double'))

const LOCALES = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const

const styleOf = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>)
const asProps = (node: { props: unknown }) => node.props as Record<string, unknown>

function prompt(locale: (typeof LOCALES)[number], overrides: Partial<React.ComponentProps<typeof PromptSheet>> = {}) {
  const copy = locale.messages.marketingConsent.prompt
  return <PromptSheet title={copy.title} sentence={copy.body} primaryLabel={copy.accept} onPrimary={vi.fn()}
    secondaryLabel={copy.decline} onSecondary={vi.fn()} onClose={vi.fn()} {...overrides} />
}

describe('PromptSheet on Android', () => {
  afterEach(() => { Object.assign(safeArea, { top: 0, bottom: 0 }) })

  it.each(LOCALES)('shows a sentence error in the slot of the sentence, announced as an alert, in $locale', (locale) => {
    const copy = locale.messages.marketingConsent.prompt
    const announce = vi.spyOn(ReactNative.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {})
    const tree = renderNavigation(prompt(locale, { sentenceError: 'It failed' }))
    const alert = tree.hosts().find((node) => node.props.children === 'It failed')!
    expect(asProps(alert)).toMatchObject({ accessibilityRole: 'alert', accessibilityLiveRegion: 'polite' })
    expect(tree.hosts().some((node) => node.props.children === copy.body)).toBe(false)
    expect(announce).toHaveBeenCalledWith('It failed')
    tree.unmount()
    announce.mockRestore()
  })

  it.each(LOCALES)('says the title once, draws it over the sentence, in $locale', (locale) => {
    const copy = locale.messages.marketingConsent.prompt
    const tree = renderNavigation(prompt(locale))
    const spoken = tree.hosts().filter((node) => asProps(node).accessible !== false && node.props.accessibilityElementsHidden !== true
      && (node.props.accessibilityLabel === copy.title && asProps(node).accessible === true || node.props.children === copy.title))
    expect(spoken).toHaveLength(1)
    const title = tree.hosts().find((node) => node.props.children === copy.title)!
    expect(asProps(title)).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' })
    expect(styleOf(title)).toMatchObject({ fontFamily: 'Geist_500Medium', fontSize: 28, textAlign: 'center' })
    const sentence = tree.hosts().find((node) => node.props.children === copy.body)!
    expect(styleOf(sentence)).toMatchObject({ fontFamily: 'Geist_400Regular', fontSize: 16, textAlign: 'center' })
    tree.unmount()
  })

  it('draws one decorative Orbit at 96 in Parado by default and in Feliz on request', () => {
    const tree = renderNavigation(prompt(LOCALES[0]))
    const mascots = () => tree.hosts().filter((node) => asProps(node)['data-orbit-state'] !== undefined)
    expect(mascots()).toHaveLength(1)
    expect(asProps(mascots()[0]!)).toMatchObject({ width: 96, 'data-orbit-state': 'parado', accessible: false, importantForAccessibility: 'no-hide-descendants' })
    tree.update(prompt(LOCALES[0], { orbitState: 'feliz' }))
    expect(asProps(mascots()[0]!)['data-orbit-state']).toBe('feliz')
    tree.unmount()
  })

  it.each([{ height: 667, size: 96, marginTop: undefined, marginBottom: undefined, gap: 12 }, { height: 624, size: 96, marginTop: undefined, marginBottom: undefined, gap: 12 }, { height: 623, size: 48, marginTop: -8, marginBottom: -16, gap: 8 }, { height: 568, size: 48, marginTop: -8, marginBottom: -16, gap: 8 }])('draws Orbit at $size with gaps of $gap in a window $height tall', ({ height, size, marginTop, marginBottom, gap }) => {
    const dimensions = vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width: 375, height, scale: 2, fontScale: 1 })
    const tree = renderNavigation(prompt(LOCALES[0]))
    expect(asProps(tree.hosts().find((node) => asProps(node)['data-orbit-state'] !== undefined)!).width).toBe(size)
    expect(styleOf(tree.hosts().find((node) => node.props.testID === 'prompt-sheet')!)).toMatchObject({ gap })
    const { marginTop: top, marginBottom: bottom } = styleOf(tree.hosts().find((node) => node.props.testID === 'prompt-sheet')!)
    expect([top, bottom]).toEqual([marginTop, marginBottom])
    tree.unmount()
    dimensions.mockRestore()
  })

  it.each([{ height: 568, header: true }, { height: 667, header: true }, { height: 700, header: true }, { height: 701, header: false }])('draws Orbit in the header row: $header, for a sheet with extra content in a window $height tall', ({ height, header }) => {
    const dimensions = vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width: 375, height, scale: 2, fontScale: 1 })
    const tree = renderNavigation(prompt(LOCALES[0], { children: <Text testID="extra">Extra</Text> }))
    const mascots = tree.hosts().filter((node) => asProps(node)['data-orbit-state'] !== undefined)
    expect(mascots).toHaveLength(1)
    expect(asProps(mascots[0]!).width).toBe(header ? 48 : 96)
    const slot = tree.hosts().find((node) => node.props.testID === 'prompt-sheet-header-orbit')
    expect(Boolean(slot)).toBe(header)
    if (slot) {
      expect(asProps(slot)).toMatchObject({ pointerEvents: 'none', accessible: false, importantForAccessibility: 'no-hide-descendants' })
      expect(styleOf(slot)).toMatchObject({ position: 'absolute', height: 48, alignItems: 'center' })
      expect(slot.findAll((node) => asProps(node)['data-orbit-state'] !== undefined && typeof node.type === 'string')).toHaveLength(1)
    }
    const content = tree.hosts().find((node) => node.props.testID === 'prompt-sheet')!
    expect(content.findAll((node) => asProps(node)['data-orbit-state'] !== undefined && typeof node.type === 'string')).toHaveLength(header ? 0 : 1)
    expect(styleOf(content).marginTop).toBe(header ? -8 : undefined)
    expect(styleOf(content).marginBottom).toBe(header ? -24 : undefined)
    const title = tree.hosts().find((node) => node.props.children === en.marketingConsent.prompt.title)!
    const copy = content.findAll((node) => node !== content && typeof node.type === 'string' && node.props.style != null && styleOf(node).gap !== undefined && node.findAll((child) => child === title).length > 0)[0]!
    expect([styleOf(content).gap, styleOf(copy).gap]).toEqual(header ? [8, 8] : [12, 12])
    expect(tree.hosts().some((node) => node.props.accessibilityLabel === 'common.close')).toBe(true)
    tree.unmount()
    dimensions.mockRestore()
  })

  it.each([
    { name: 'puts Orbit in the header row of a sheet with extra content when the insets leave 700 or less', height: 760, extra: true, size: 48, header: true },
    { name: 'keeps the raw window height for a sheet with no extra content', height: 650, extra: false, size: 96, header: false },
  ])('$name', ({ height, extra, size, header }) => {
    Object.assign(safeArea, { top: 47, bottom: 34 })
    const dimensions = vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width: 375, height, scale: 2, fontScale: 1 })
    const tree = renderNavigation(prompt(LOCALES[0], extra ? { children: <Text testID="extra">Extra</Text> } : {}))
    expect(asProps(tree.hosts().find((node) => asProps(node)['data-orbit-state'] !== undefined)!).width).toBe(size)
    expect(tree.hosts().some((node) => node.props.testID === 'prompt-sheet-header-orbit')).toBe(header)
    tree.unmount()
    dimensions.mockRestore()
  })

  it('keeps Orbit at 96 in the body of a sheet with no extra content at 667', () => {
    const dimensions = vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width: 375, height: 667, scale: 2, fontScale: 1 })
    const tree = renderNavigation(prompt(LOCALES[0]))
    expect(asProps(tree.hosts().find((node) => asProps(node)['data-orbit-state'] !== undefined)!).width).toBe(96)
    expect(tree.hosts().some((node) => node.props.testID === 'prompt-sheet-header-orbit')).toBe(false)
    tree.unmount()
    dimensions.mockRestore()
  })

  it('centres Orbit, the title and the sentence on one axis in a column of at most 420', () => {
    const tree = renderNavigation(prompt(LOCALES[0]))
    const content = tree.hosts().find((node) => node.props.testID === 'prompt-sheet')!
    expect(styleOf(content)).toMatchObject({ alignItems: 'center', alignSelf: 'center', maxWidth: 420, gap: 12 })
    tree.unmount()
  })

  it('stacks the filled action over the ghost action and the quiet one, all small and full width', () => {
    const tree = renderNavigation(prompt(LOCALES[0], { tertiaryLabel: 'Not now', onTertiary: vi.fn() }))
    const actions = tree.hosts().filter((node) => /^button-/.test(String(node.props.testID)))
    expect(actions.map((node) => node.props.testID)).toEqual(['button-primary-sm', 'button-ghost-sm', 'button-ghost-sm'])
    expect(actions.map((node) => renderedText(node))).toEqual([en.marketingConsent.prompt.accept, en.marketingConsent.prompt.decline, 'Not now'])
    expect(actions.map((node) => styleOf(node).width)).toEqual(['100%', '100%', '100%'])
    const rows = tree.hosts().filter((node) => node.props.testID !== 'prompt-sheet' && { ...styleOf(node) }.maxWidth === 420)
    expect(rows.map((node) => styleOf(node).width)).toEqual(['100%', '100%', '100%'])
    tree.unmount()
  })

  it('runs each action once', () => {
    const [onPrimary, onSecondary, onTertiary] = [vi.fn(), vi.fn(), vi.fn()]
    const tree = renderNavigation(prompt(LOCALES[0], { onPrimary, onSecondary, tertiaryLabel: 'Not now', onTertiary }))
    for (const node of tree.hosts().filter((host) => /^button-/.test(String(host.props.testID)))) press(node)
    expect([onPrimary, onSecondary, onTertiary].map((handler) => handler.mock.calls.length)).toEqual([1, 1, 1])
    tree.unmount()
  })

  it('disables the filled action while busy', () => {
    const onPrimary = vi.fn()
    const tree = renderNavigation(prompt(LOCALES[0], { primaryBusy: true, onPrimary }))
    press(tree.hosts().find((node) => node.props.testID === 'button-primary-sm')!)
    expect(onPrimary).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('keeps the children under the sentence, and the notice over the actions', () => {
    const tree = renderNavigation(prompt(LOCALES[0], { notice: <Text testID="notice">Failed</Text>, children: <Text testID="extra">Extra</Text> }))
    const hosts = tree.hosts()
    const content = hosts.find((node) => node.props.testID === 'prompt-sheet')!
    expect(content.findAll((node) => node.props.testID === 'extra')).not.toHaveLength(0)
    expect(content.findAll((node) => /^button-|^notice$/.test(String(node.props.testID)))).toHaveLength(0)
    const order = hosts.map((node) => String(node.props.testID)).filter((id) => /^button-|^notice$|^extra$/.test(id))
    expect(order).toEqual(['extra', 'notice', 'button-primary-sm', 'button-ghost-sm'])
    tree.unmount()
  })

  it('keeps the close path of the sheet host: the close control runs onClose, and closeSheet runs the exit action in its place', () => {
    const outcomes: string[] = []
    function Host({ exits }: Readonly<{ exits: boolean }>) {
      const { sheetRef, closeSheet } = useSheetHost()
      return <PromptSheet key={String(exits)} ref={sheetRef} title="Title" primaryLabel="Go" onPrimary={() => closeSheet(() => outcomes.push('exit'))} onClose={() => outcomes.push('close')} />
    }
    const tree = renderNavigation(<Host exits />)
    press(tree.hosts().find((node) => node.props.testID === 'button-primary-sm')!)
    expect(outcomes).toEqual(['exit'])
    tree.update(<Host exits={false} />)
    press(tree.hosts().find((node) => node.props.accessibilityLabel === 'common.close')!)
    expect(outcomes).toEqual(['exit', 'close'])
    tree.unmount()
  })
})
