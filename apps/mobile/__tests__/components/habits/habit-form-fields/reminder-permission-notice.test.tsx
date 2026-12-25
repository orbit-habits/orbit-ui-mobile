import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { pressableStyle } from '@/__tests__/support/press-feedback'
import { ReminderPermissionNotice } from '@/components/habits/habit-form-fields/reminder-permission-notice'
import { PaperScope } from '@/components/kit/paper'
import { createTokensV2, getRuntimeTheme } from '@/lib/theme'
import { PaperThemeProvider } from '@/lib/theme-provider'
import { useAppTheme } from '@/lib/use-app-theme'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))

const saved = getRuntimeTheme().themeMode

function InTheme({ mode, children }: Readonly<{ mode: 'dark' | 'light'; children: React.ReactNode }>) {
  return <PaperThemeProvider theme={{ ...useAppTheme(), savedTheme: mode }} paper={mode}>{children}</PaperThemeProvider>
}

function mountNotice(element: React.ReactElement) {
  let tree!: ReactTestRenderer
  void act(() => { tree = create(element) })
  const control = () => tree.root.findAll((node) => String(node.type) === 'Pressable')[0]!
  return { tree, control }
}

describe('the notice that the notifications are off', () => {
  it('is one padded control that opens the settings', () => {
    const tokens = createTokensV2('orange', saved)
    const onPress = vi.fn()
    const { tree, control } = mountNotice(<ReminderPermissionNotice visible onPress={onPress} />)
    expect(control().props).toMatchObject({ accessibilityRole: 'button', accessibilityLabel: 'habits.form.reminderPermissionNeeded', accessibilityHint: 'habits.form.reminderSettingsHint' })
    const liveText = control().findAll((node) => String(node.type) === 'Text' && node.props.accessibilityLiveRegion === 'polite')
    expect(liveText.map((node) => node.props.children)).toEqual(['habits.form.reminderPermissionNeeded'])
    expect(pressableStyle(control(), false).minHeight).toBe(48)
    expect(pressableStyle(control(), true)).toMatchObject({ backgroundColor: tokens.bgHover, paddingHorizontal: 8, paddingVertical: 8 })
    void act(() => { (control().props.onHoverIn as () => void)() })
    expect(pressableStyle(control(), false)).toMatchObject({ backgroundColor: tokens.bgHover, paddingHorizontal: 8, paddingVertical: 8 })
    void act(() => { (control().props.onHoverOut as () => void)() })
    void act(() => { (control().props.onFocus as (event: object) => void)({}) })
    expect(StyleSheet.flatten(control().findAll((node) => String(node.type) === 'View').at(-1)!.props.style as StyleProp<ViewStyle>)).toMatchObject({ outlineWidth: 2, outlineOffset: -4, outlineColor: tokens.fg1 })
    void act(() => { (control().props.onBlur as (event: object) => void)({}) })
    void act(() => { (control().props.onPress as () => void)() })
    expect(onPress).toHaveBeenCalledOnce()
    void act(() => tree.update(<></>))
  })

  it('says nothing and takes no press while the notifications are on', () => {
    const { tree, control } = mountNotice(<ReminderPermissionNotice visible={false} onPress={vi.fn()} />)
    expect(control().props).toMatchObject({ accessible: false, disabled: true })
    expect(control().props.accessibilityLabel).toBeUndefined()
    void act(() => tree.update(<></>))
  })

  it.each([['dark', 'light'], ['light', 'dark']] as const)('takes the ink and the fill of the paper that it stands on in the %s theme', (themeMode, paper) => {
    const tokens = createTokensV2('orange', paper)
    const { tree, control } = mountNotice(<InTheme mode={themeMode}><PaperScope tone="flip"><ReminderPermissionNotice visible onPress={vi.fn()} /></PaperScope></InTheme>)
    const words = control().findAll((node) => String(node.type) === 'Text')[0]!
    const box = tree.root.findAll((node) => String(node.type) === 'View')[0]!
    expect(StyleSheet.flatten(words.props.style as StyleProp<TextStyle>).color).toBe(tokens.fg2)
    expect(StyleSheet.flatten(box.props.style as StyleProp<ViewStyle>).backgroundColor).toBe(tokens.bgWell)
    void act(() => tree.update(<></>))
  })
})
