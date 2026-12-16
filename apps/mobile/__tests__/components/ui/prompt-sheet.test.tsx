import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PromptSheet } from '@/components/ui/prompt-sheet'
import { useSheetHost } from '@/components/ui/sheet'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import { expectStackedSheetActions, sheetSlotButtons } from '@/__tests__/support/sheet-slots'
import { renderedText } from '../../support/react-test-renderer'
import { press, renderNavigation } from './navigation-render'

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

const LOCALES = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const
const react = require('react-test-renderer') as typeof import('react-test-renderer')

const styleOf = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>)
const asProps = (node: { props: unknown }) => node.props as Record<string, unknown>

function prompt(locale: (typeof LOCALES)[number], overrides: Partial<React.ComponentProps<typeof PromptSheet>> = {}) {
  const copy = locale.messages.marketingConsent.prompt
  return <PromptSheet title={copy.title} sentence={copy.body} primaryLabel={copy.accept} onPrimary={vi.fn()}
    secondaryLabel={copy.decline} onSecondary={vi.fn()} onClose={vi.fn()} {...overrides} />
}

afterEach(() => sheetTestControls.defer(false))

describe('PromptSheet on Android', () => {
  it.each(LOCALES)('names the sheet by its title and draws the title as the heading and the sentence under it, in $locale', (locale) => {
    const copy = locale.messages.marketingConsent.prompt
    const tree = renderNavigation(prompt(locale))
    const sheet = tree.hosts().find((node) => node.type === 'Sheet')!
    expect(asProps(sheet)).toMatchObject({ accessibleTitle: copy.title })
    expect(asProps(sheet).title).toBeUndefined()
    const heading = tree.hosts().find((node) => node.props.accessibilityRole === 'header')!
    expect(heading.props.children).toBe(copy.title)
    expect(styleOf(heading)).toMatchObject({ fontFamily: 'SpaceGrotesk_500Medium', fontSize: 28, lineHeight: 33, textAlign: 'center' })
    const sentence = tree.hosts().find((node) => node.props.children === copy.body)!
    expect(styleOf(sentence)).toMatchObject({ fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 24, textAlign: 'center' })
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

  it('keeps the notice in the footer and the children under the sentence', () => {
    const tree = renderNavigation(prompt(LOCALES[0], { notice: <Text testID="notice">Failed</Text>, children: <Text testID="extra">Extra</Text> }))
    const hosts = tree.hosts()
    expect(hosts.find((node) => node.props.testID === 'prompt-sheet')!.findAll((node) => node.props.testID === 'extra')).not.toHaveLength(0)
    expect(hosts.find((node) => node.type === 'SheetActions')!.findAll((node) => node.props.testID === 'notice')).not.toHaveLength(0)
    tree.unmount()
  })

  it('keeps the close path of the sheet host: the close control runs onClose and closeSheet runs the exit action after the dismissal', () => {
    const onClose = vi.fn()
    const exit = vi.fn()
    function Host() {
      const { sheetRef, closeSheet } = useSheetHost()
      return <PromptSheet ref={sheetRef} title="Title" primaryLabel="Go" onPrimary={() => closeSheet(exit)} onClose={onClose} />
    }
    sheetTestControls.defer(true)
    const tree = renderNavigation(<Host />)
    press(tree.hosts().find((node) => node.props.testID === 'button-primary-sm')!)
    expect(exit).not.toHaveBeenCalled()
    void react.act(() => sheetTestControls.completeDismissal())
    expect(exit).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    press(tree.hosts().find((node) => node.props.accessibilityLabel === 'attempt-dismiss')!)
    void react.act(() => sheetTestControls.completeDismissal())
    expect(onClose).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('pins the actions in the footer and nothing in the body', () => {
    const tree = renderNavigation(prompt(LOCALES[0]))
    const sheetRoot = tree.hosts()[0]!
    expect(sheetSlotButtons(sheetRoot, 'SheetActions')).toEqual([en.marketingConsent.prompt.accept, en.marketingConsent.prompt.decline])
    expect(sheetSlotButtons(sheetRoot, 'SheetBody')).toEqual([])
    expectStackedSheetActions(sheetRoot)
    tree.unmount()
  })
})
