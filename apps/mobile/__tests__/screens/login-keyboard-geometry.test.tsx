import React from 'react'
import { Platform, View } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { authTranslator, createLoginScreenFixture } from '@orbit/shared/__tests__/auth-screen-fixtures'
import { resolveMotionPreset, type MotionScenario } from '@orbit/shared/theme'
import { LoginContent } from '@/components/auth/login-content'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { __emitKeyboardEvent, __resetTestHostConfig, __setWindowDimensions } from '../../test-mocks/react-native'

const { act, create } = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SCREENS = [
  { name: '360 x 640 Android', width: 360, height: 640, top: 24, bottom: 24, keyboard: 280 },
  { name: '375 x 667 iPhone SE', width: 375, height: 667, top: 20, bottom: 0, keyboard: 235 },
  { name: '402 x 874 iPhone 17', width: 402, height: 874, top: 62, bottom: 34, keyboard: 302 },
]
const STEPS = ['email', 'code'] as const
type CheckState = 'interactive' | 'failed' | 'solved'

const mocks = vi.hoisted((): { flow: Record<string, unknown>; insets: { top: number; bottom: number } } => ({ flow: {}, insets: { top: 0, bottom: 0 } }))
vi.mock('react-i18next', async (importOriginal) => {
  const { testI18n } = await import('@/__tests__/support/i18n')
  const actual = await importOriginal<typeof import('react-i18next')>()
  return {
    ...actual,
    useTranslation: () => ({ t: (mocks.flow as { t: (key: string) => string }).t, i18n: { language: 'pt-BR' } }),
    Trans: (props: Parameters<typeof actual.Trans>[0]) => actual.Trans({ ...props, i18n: testI18n, tOptions: { ...props.tOptions, lng: 'pt-BR' } }),
  }
})
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ ...mocks.insets, left: 0, right: 0 }) }))
vi.mock('@/app/use-login-flow', () => ({ useLoginFlow: () => mocks.flow }))
vi.mock('react-native-webview', () => ({ WebView: (props: Record<string, unknown>) => React.createElement('WebView', props) }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))
vi.mock('@/lib/motion', () => ({ usePrefersReducedMotion: () => true, toAnimatedEasing: (value: unknown) => value, useResolvedMotionPreset: (scenario: MotionScenario) => resolveMotionPreset(scenario, true) }))

interface Tree { root: { findAll: (predicate: (node: { type: unknown; props: Record<string, unknown> }) => boolean) => { props: Record<string, unknown> }[] }; unmount: () => void; toJSON: () => never }
let tree: Tree | null = null

async function render(step: (typeof STEPS)[number], screen: (typeof SCREENS)[number], keyboard: number) {
  __setWindowDimensions({ width: screen.width, height: screen.height, scale: 2, fontScale: 1 })
  mocks.insets = { top: screen.top, bottom: keyboard > 0 ? 0 : screen.bottom }
  mocks.flow = { ...createLoginScreenFixture(step, 'pt-BR'), t: authTranslator('pt-BR'), turnstileSiteKey: 'site-key', turnstileResetKey: 0, onTurnstileToken: vi.fn(),
    setEmail: vi.fn(), sendCode: vi.fn(), verifyCode: vi.fn(), resendCode: vi.fn(), backToEmail: vi.fn(), onCodeChange: vi.fn() }
  if (keyboard > 0) act(() => __emitKeyboardEvent(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', { endCoordinates: { screenY: screen.height - keyboard } }))
  await act(async () => { tree = create(<View style={{ width: screen.width, height: screen.height }}><LoginContent /></View>); await Promise.resolve() })
  return tree!
}

function showCheck(current: Tree, check: CheckState) {
  const bridge = current.root.findAll((node) => node.type === 'WebView')[0]
  if (!bridge) return
  act(() => (bridge.props.onMessage as (event: object) => void)({ nativeEvent: { data: JSON.stringify({ state: check }) } }))
}

function problems(current: Tree, screen: (typeof SCREENS)[number], keyboard: number) {
  return controlProblems(controlBoxes(current.toJSON(), screen.width, { endScrolls: true }), { width: screen.width, top: screen.top, bottom: screen.height - (keyboard > 0 ? keyboard : screen.bottom) })
}

afterEach(() => {
  if (tree) act(() => tree!.unmount())
  tree = null
  __resetTestHostConfig()
  __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 })
})

describe('mobile sign-in with the keyboard open', () => {
  const cases = SCREENS.flatMap((screen) => STEPS.map((step) => ({ screen, step, name: screen.name })))

  it.each(cases)('has every control of the $step screen in view above the keyboard, 44 points or more, and none over another, on the $name', async ({ screen, step }) => {
    const current = await render(step, screen, screen.keyboard)
    expect(controlBoxes(current.toJSON(), screen.width, { endScrolls: true }).length, 'the screen has controls').toBeGreaterThan(2)
    const found = problems(current, screen, screen.keyboard)
    expect(found, found.join(' | ')).toEqual([])
  })

  it.each(cases)('keeps the same rule with the keyboard open while the check shows its challenge, on the $step screen of the $name', async ({ screen, step }) => {
    const current = await render(step, screen, screen.keyboard)
    for (const check of ['interactive', 'solved', 'failed'] as const) {
      showCheck(current, check)
      const found = problems(current, screen, screen.keyboard)
      expect(found, `${check}: ${found.join(' | ')}`).toEqual([])
    }
  })

  it.each(cases)('takes the other ways to sign in away while the keyboard is open on the $step screen of the $name, and keeps the field and the primary action', async ({ screen, step }) => {
    const names = async (keyboard: number) => {
      const current = await render(step, screen, keyboard)
      const found = controlBoxes(current.toJSON(), screen.width, { endScrolls: true }).map((control) => control.name)
      act(() => current.unmount())
      tree = null
      __resetTestHostConfig()
      return found
    }
    const closed = await names(0)
    const open = await names(screen.keyboard)
    const providers = closed.filter((name) => /Google|Apple/.test(name))
    expect(providers.length > 0, 'the email screen offers the providers').toBe(step === 'email')
    expect(open).toEqual(closed.filter((name) => !providers.includes(name)))
    expect(open.length, 'the field and the primary action stay').toBeGreaterThanOrEqual(2)
  })
})
