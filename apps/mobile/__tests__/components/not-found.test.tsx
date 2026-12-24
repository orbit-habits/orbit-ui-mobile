import { expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import NotFoundScreen from '@/app/+not-found'
vi.unmock('react-i18next')
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

async function mount(locale = 'en') {
  const i18n = createInstance()
  await i18n.use(initReactI18next).init({ lng: locale, resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } } })
  let tree!: ReactTestRenderer
  await act(() => { tree = create(<I18nextProvider i18n={i18n}><NotFoundScreen /></I18nextProvider>) })
  return tree
}

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => ({ replace }) }))
it.each([
  { locale: 'en', messages: en },
  { locale: 'pt-BR', messages: ptBR },
])('returns a missing page to Today with the drawn action in $locale', async ({ locale, messages }) => {
  const action = messages.notFoundPage.action
  const tree = await mount(locale)
  const buttons = tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && node.findAll((child) => child.props.children === action).length > 0)
  expect(buttons).toHaveLength(1)
  const title = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'header')[0]!
  expect(title.props.accessibilityLabel).toBe(messages.notFoundPage.title)
  expect(tree.root.findAll((node) => String(node.type) === 'Text' && node.props.children === messages.notFoundPage.description)).toHaveLength(1)
  const press = buttons[0]!.props.onPress as () => void
  await act(() => { press() })
  expect(replace).toHaveBeenCalledWith('/')
  await act(() => { tree.update(<></>) })
})

it.each([412, 1024])('renders the drawn missing-page title at %ipx, stretched, in at most the size of its maximum', async (width) => {
  __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 })
  const tree = await mount()
  const title = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'header')[0]!
  expect(StyleSheet.flatten(title.props.style)).toMatchObject({ alignSelf: 'stretch' })
  const lines = title.findAll((node) => String(node.type) === 'Text')
  expect(lines.length).toBeGreaterThan(0)
  for (const line of lines) {
    const size = StyleSheet.flatten(line.props.style as StyleProp<TextStyle>).fontSize as number
    expect(size).toBeGreaterThanOrEqual(20)
    expect(size).toBeLessThanOrEqual(38)
  }
  const surface = tree.root.findAll((node) => String(node.type) === 'ScrollView')[0]!
  expect(StyleSheet.flatten(surface.props.contentContainerStyle as StyleProp<ViewStyle>).paddingLeft).toBeGreaterThanOrEqual(16)
  await act(() => { tree.update(<></>) })
})
