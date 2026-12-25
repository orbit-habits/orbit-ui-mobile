import React from 'react'
import { View } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildOnboardingScheduleFromPhrase, ONBOARDING_REMIND_STEP, ONBOARDING_WHAT_STEP, ONBOARDING_WHEN_STEP } from '@orbit/shared/utils'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { __emitKeyboardEvent, __resetTestHostConfig, __setWindowDimensions } from '@/test-mocks/react-native'
import { testI18n } from '@/__tests__/support/i18n'
import { GuidedOnboardingFlow, type GuidedOnboardingProps } from '@/components/onboarding/guided-onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const mocks = vi.hoisted(() => ({ language: 'pt-BR' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/components/ui/flow-screen', async () => {
  const { View: HostView } = await import('react-native')
  return { FlowScreen: ({ children }: { children: React.ReactNode }) => <HostView style={{ flex: 1 }}>{children}</HostView> }
})
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (time: string | null) => time ?? '' }) }))
vi.mock('@/components/ui/app-text-input', () => ({ AppTextInput: (props: Record<string, unknown>) => React.createElement('TextInput', props) }))

const PHONES = [
  { name: '360 x 640', width: 360, height: 640, keyboard: 280 },
  { name: '320 x 640', width: 320, height: 640, keyboard: 280 },
  { name: '375 x 667', width: 375, height: 667, keyboard: 235 },
  { name: '412 x 915', width: 412, height: 915, keyboard: 300 },
] as const
const SCREENS = [
  { name: 'intro', introSeen: false, scrollsToEnd: false },
  { name: 'what', introSeen: true, scrollsToEnd: true },
  { name: 'what with the empty-submit hint', introSeen: true, scrollsToEnd: false, press: 'button-primary' },
  { name: 'when (how often)', introSeen: true, scrollsToEnd: true, step: ONBOARDING_WHEN_STEP, phrase: 'walk outside' },
  { name: 'when with a daily phrase', introSeen: true, scrollsToEnd: true, step: ONBOARDING_WHEN_STEP, phrase: 'walk outside every day at 8am' },
  { name: 'remind', introSeen: true, scrollsToEnd: true, step: ONBOARDING_REMIND_STEP, phrase: 'walk outside every day at 8am' },
] as const
const noop = () => {}
let tree: (ReactTestRenderer & { toJSON: () => never }) | null = null
afterEach(async () => { if (tree) await act(() => tree!.unmount()); tree = null; __resetTestHostConfig() })

function props(screen: { step?: number; phrase?: string; name?: string }): GuidedOnboardingProps {
  const phrase = screen.phrase ?? ''
  return {
    step: screen.step ?? ONBOARDING_WHAT_STEP, sentence: phrase, locale: 'pt-BR', marks: [], isLive: true, emoji: '◎', schedule: buildOnboardingScheduleFromPhrase(phrase, 'pt-BR'), dueTime: '',
    proposed: false, correcting: false, atLimit: false, allowance: 5, createFailed: false, creating: false, suggestionPending: false, phraseReads: 0, reminderDecision: 'idle',
    reminderState: 'ask', createdTitle: '', onAccount: noop, onSentence: noop, onContinueWhat: noop, onStarter: noop, onCorrect: noop, onToggleDay: noop, onTime: noop,
    onMode: noop, onFrequencyUnit: noop, onQuantity: noop, onIntervalWeeks: noop, onSave: noop, onAllow: noop, onContinueWithout: noop, onEditSchedule: noop,
    habitEmoji: '', emojiProposed: false, onEmoji: noop, completionPending: false, offline: false, notices: null, onBack: noop, onSkip: noop, leaveFailed: false, open: true, ended: false, onEndedDismiss: noop,
  }
}

function press(label: string) {
  const [target] = tree!.root.findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith(label) && typeof node.props.onPress === 'function')
  ;(target!.props.onPress as () => void)()
}

describe.each(['pt-BR', 'en'])('guided onboarding screens in %s on a phone', (language) => {
  const cases = PHONES.flatMap((phone) => SCREENS.flatMap((screen) => [0, phone.keyboard].map((keyboard) => ({ phone, screen, keyboard }))))
  it.each(cases)('has every control of the $screen.name screen in view, 44 points or more, and none over another, at $phone.name with a keyboard of $keyboard', async ({ phone, screen, keyboard }) => {
    mocks.language = language
    __setWindowDimensions({ width: phone.width, height: phone.height, scale: 1, fontScale: 1 })
    if (keyboard > 0) await act(() => { __emitKeyboardEvent('keyboardDidShow', { endCoordinates: { screenY: phone.height - keyboard } }) })
    useOnboardingDraftStore.setState({ introSeen: screen.introSeen })
    await act(() => { tree = create(<View style={{ width: phone.width, height: phone.height }}><GuidedOnboardingFlow {...props(screen)} onContinueWhat={noop} /></View>) as never })
    if ('press' in screen) await act(() => { press(screen.press) })
    const controls = controlBoxes(tree!.toJSON(), phone.width, { endScrolls: screen.scrollsToEnd })
    expect(controls.length, 'the screen has controls').toBeGreaterThan(1)
    const found = controlProblems(controls, { width: phone.width, top: 0, bottom: phone.height - keyboard })
    expect(found, found.join(' | ')).toEqual([])
  })
})

it.each([['week', 'Você usou as 100 mensagens de IA da semana.'], ['day', 'Você usou as 100 mensagens de IA de hoje.']] as const)('says that the allowance of the %s is used', async (allowancePeriod, words) => {
  mocks.language = 'pt-BR'
  useOnboardingDraftStore.setState({ introSeen: true })
  const summary = { ...props({ step: ONBOARDING_WHEN_STEP, phrase: 'andar todo dia às 8:00' }), atLimit: true, allowance: 100, allowancePeriod }
  await act(() => { tree = create(<GuidedOnboardingFlow {...summary} />) as never })
  expect(JSON.stringify(tree!.toJSON())).toContain(words)
})
