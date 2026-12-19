import { describe, expect, it, vi } from 'vitest'
import { StyleSheet, type StyleProp, type ViewStyle, type TextStyle, View, Pressable } from 'react-native'
import { Touchable as GestureTouchable } from 'react-native-gesture-handler'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { SelectionTray } from '@/components/habits/selection-tray'
import { AstraAllowancePanel } from '@/components/profile/astra-allowance-panel'
import { PromptQuietAction } from '@/components/ui/prompt-quiet-action'
import { PillButton } from '@/components/ui/pill-button'
import { createTokensV2 } from '@/lib/theme'
import { pressableStyle } from '@/__tests__/support/press-feedback'

const state = vi.hoisted((): { mode: 'dark' | 'light'; reducedMotion: boolean } => ({ mode: 'dark', reducedMotion: false }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: state.mode }) }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/motion')>()), usePrefersReducedMotion: () => state.reducedMotion }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
const noop = () => {}

function selectionTray(allSelected: boolean, disabled: boolean, completionReadOnly = false) {
  return <SelectionTray onMove={() => {}} moveLabel="Move selected" count={disabled ? 0 : 2} allSelected={allSelected} completionReadOnly={completionReadOnly}
    onSelectAll={noop} onDeselectAll={noop} onLog={noop} onSkip={noop} onDelete={noop} onClose={noop}
    countSuffixLabel="selected" selectAllLabel="Select all" deselectAllLabel="Deselect all"
    logLabel="Log" skipLabel="Skip" deleteLabel="Delete" closeLabel="Close" />
}

function renderedTree(element: React.ReactElement) {
  let tree!: ReturnType<typeof renderer.create>
  void renderer.act(() => { tree = renderer.create(element) })
  return tree
}

function renderedButtons(element: React.ReactElement) {
  return renderedTree(element).root.findAll((node) => node.type === Pressable || node.type === GestureTouchable)
}

function pressScaleLayer(button: import('react-test-renderer').ReactTestInstance) {
  let layer = button.parent
  while (layer && layer.props['data-slot'] !== 'press-scale') layer = layer.parent
  return layer ? StyleSheet.flatten(layer.props.style as StyleProp<ViewStyle>) : undefined
}

function resolvedStyle(button: import('react-test-renderer').ReactTestInstance, pressed: boolean) {
  if (button.type !== GestureTouchable) return pressableStyle(button, pressed)
  if (pressed) void renderer.act(() => { (button.props.onPressIn as () => void)() })
  const layer = button.findAll((node) => node.type === View && (node.props['data-press-fill'] !== undefined || node.props.testID === 'selection-all-fill'))[0]!
  const fill = StyleSheet.flatten(layer.props.style as StyleProp<ViewStyle>)
  const style = { ...StyleSheet.flatten(button.props.style as StyleProp<ViewStyle>), backgroundColor: fill.opacity === 0 ? 'transparent' : fill.backgroundColor }
  if (pressed) void renderer.act(() => { (button.props.onPressOut as () => void)() })
  return style
}

describe('neutral press feedback on Android', () => {
  it.each(['dark', 'light'] as const)('uses the neutral role and restores rest in %s with reduced motion', (mode) => {
    state.mode = mode
    state.reducedMotion = true
    const buttons = renderedButtons(<>
      {selectionTray(false, false)}
      {selectionTray(true, false)}
      <AstraAllowancePanel profile={createMockProfile()} onPlanAction={noop} />
      <PillButton variant="ghost" accessibleName="Ghost">Ghost</PillButton>
      <View style={{ backgroundColor: createTokensV2('orange', mode).bgElev }}><PromptQuietAction accessibleName="Quiet">Quiet</PromptQuietAction></View>
    </>)
    expect(buttons).toHaveLength(15)
    for (const button of buttons) {
      const rest = resolvedStyle(button, false)
      expect(rest.backgroundColor ?? 'transparent').toBe('transparent')
      expect(Number(rest.minHeight ?? rest.height) + 2 * Number(button.props.hitSlop ?? 0)).toBeGreaterThanOrEqual(48)
      expect(Number(rest.minWidth ?? rest.width) + 2 * Number(button.props.hitSlop ?? 0)).toBeGreaterThanOrEqual(48)
      const pressed = resolvedStyle(button, true)
      expect(pressed.backgroundColor).toBe(button.props.accessibilityLabel !== 'Ghost' && button.props.accessibilityLabel !== 'profile.allowance.seePro' ? createTokensV2('orange', mode).bgHoverOpaque : createTokensV2('orange', mode).bgHover)
      expect(pressed.transform ?? [{ scale: 1 }]).toEqual([{ scale: 1 }])
      expect(pressed.overflow).toBe('hidden')
      expect(pressed.borderRadius).toBeGreaterThan(0)
      expect(resolvedStyle(button, false)).toEqual(rest)
    }
  })

  it.each(['dark', 'light'] as const)('keeps select-all text legible on press and restores it in %s', (mode) => {
    state.mode = mode
    const tokens = createTokensV2('orange', mode)
    for (const allSelected of [false, true]) {
      const button = renderedTree(selectionTray(allSelected, false)).root.findAll((node) => node.type === GestureTouchable && node.props.accessibilityLabel === undefined)[0]!
      const label = () => button.findAll((node) => String(node.type) === 'AnimatedText')[0]!
      const labelStyle = () => StyleSheet.flatten(label().props.style as StyleProp<TextStyle>)
      expect(label().props.children).toBe(allSelected ? 'Deselect all' : 'Select all')
      const rest = labelStyle()
      void renderer.act(() => { (button.props.onPressIn as () => void)() })
      const pressed = labelStyle()
      void renderer.act(() => { (button.props.onPressOut as () => void)() })
      expect(resolvedStyle(button, true).borderRadius).toBe(999)
      expect(rest.color).toBe(tokens.fg2)
      expect(pressed.color).toBe(tokens.fg1)
      expect(contrastOnSurface(String(pressed.color), [tokens.bg, tokens.bgSheet, tokens.bgHoverOpaque])).toBeGreaterThanOrEqual(4.5)
      expect(labelStyle()).toEqual(rest)
    }
  })

  it.each([false, true])('retains fills beside scale when motion is enabled (allSelected: %s)', (allSelected) => {
    state.reducedMotion = false
    for (const button of renderedButtons(<>{selectionTray(allSelected, false)}<PillButton variant="ghost" accessibleName="Ghost">Ghost</PillButton></>)) {
      const pressed = resolvedStyle(button, true)
      expect(pressed).toMatchObject({ backgroundColor: button.props.accessibilityLabel === 'Ghost' ? createTokensV2('orange', state.mode).bgHover : createTokensV2('orange', state.mode).bgHoverOpaque })
      if (button.type === GestureTouchable) {
        void renderer.act(() => { (button.props.onPressIn as () => void)() })
        expect(pressScaleLayer(button)?.transform).toEqual([{ scale: 0.96 }])
        void renderer.act(() => { (button.props.onPressOut as () => void)() })
        expect(pressScaleLayer(button)?.transform).toEqual([{ scale: 1 }])
      } else expect(pressed.transform).toEqual([{ scale: 0.96 }])
      expect(resolvedStyle(button, false).transform ?? [{ scale: 1 }]).toEqual([{ scale: 1 }])
    }
  })

  it('keeps disabled, loading and read-only controls at rest', () => {
    for (const button of renderedButtons(<>
      {selectionTray(false, true)}
      {selectionTray(false, false, true)}
      <PillButton variant="ghost" disabled>Disabled</PillButton>
      <PillButton variant="ghost" loading>Saving</PillButton>
    </>).filter((button) => button.props.disabled)) {
      expect(resolvedStyle(button, true)).toEqual(resolvedStyle(button, false))
      expect(button.props.accessibilityState).toMatchObject({ disabled: true })
    }
  })
})
