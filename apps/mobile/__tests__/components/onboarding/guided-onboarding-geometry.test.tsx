import React from 'react'
import { View } from 'react-native'
import { act, create } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildOnboardingScheduleFromPhrase, ONBOARDING_WHAT_STEP } from '@orbit/shared/utils'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { testI18n } from '@/__tests__/support/i18n'
import { GuidedOnboardingFlow, type GuidedOnboardingProps } from '@/components/onboarding/guided-onboarding-flow'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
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

const HEIGHT = 667
const PHONES = [{ width: 360, height: 780 }, { width: 375, height: 667 }, { width: 412, height: 915 }] as const
const noop = () => {}
let tree: GeometryTree | null = null
afterEach(async () => { if (tree) await act(() => tree!.unmount()); tree = null })

function props(): GuidedOnboardingProps {
  return {
    step: ONBOARDING_WHAT_STEP, sentence: '', locale: 'pt-BR', marks: [], isLive: true, emoji: '◎', schedule: buildOnboardingScheduleFromPhrase('', 'pt-BR'), dueTime: '',
    proposed: false, correcting: false, atLimit: false, allowance: 5, createFailed: false, creating: false, suggestionPending: false, phraseReads: 0, reminderDecision: 'idle',
    reminderState: 'ask', createdTitle: '', onAccount: noop, onSentence: noop, onContinueWhat: noop, onStarter: noop, onCorrect: noop, onToggleDay: noop, onTime: noop,
    onMode: noop, onFrequencyUnit: noop, onQuantity: noop, onIntervalWeeks: noop, onSave: noop, onAllow: noop, onContinueWithout: noop, onEditSchedule: noop,
    habitEmoji: '', emojiProposed: false, onEmoji: noop, completionPending: false, offline: false, notices: null, onBack: noop, onSkip: noop, leaveFailed: false,
  }
}

describe.each([320, 360, 384, 412])('guided onboarding block at %i px', (width) => {
  it.each([[false, 'talk'], [true, 'what']] as const)('centres the block in the space between the header and the primary action, intro seen %s', async (introSeen, stepKey) => {
    useOnboardingDraftStore.setState({ introSeen })
    __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
    await act(() => { tree = create(<View style={{ width, height: HEIGHT }}><GuidedOnboardingFlow {...props()} /></View>) as GeometryTree })
    const boxes = measureSafeArea(tree!.toJSON(), (host) => host.type === 'ScrollView' ? 'free-area' : host.props.testID === `question-flow-step-${stepKey}` ? 'block' : undefined, { width, height: HEIGHT })
    const free = boxes.get('free-area')!
    const block = boxes.get('block')!
    expect(free.bottom - free.top).toBeGreaterThan(block.bottom - block.top)
    expect(Math.abs((block.top + block.bottom) / 2 - (free.top + free.bottom) / 2)).toBeLessThanOrEqual(1)
  })
})

function press(label: string) {
  const [target] = tree!.root.findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith(label) && typeof node.props.onPress === 'function')
  ;(target!.props.onPress as () => void)()
}

describe.each(['pt-BR', 'en'])('guided onboarding screens in %s on a phone', (language) => {
  it.each(PHONES)('shows each screen with no vertical scroll, one 48 mascot and an icon on each option at $width by $height', async ({ width, height }) => {
    mocks.language = language
    __setWindowDimensions({ width, height, scale: 1, fontScale: 1 })
    const measured: string[] = []
    const screens = [
      { name: 'intro', introSeen: false, step: 'talk', after: undefined },
      { name: 'what', introSeen: true, step: 'what', after: undefined },
      { name: 'what with the empty-submit hint', introSeen: true, step: 'what', after: () => press('button-primary') },
    ] as const
    for (const { name, introSeen, step, after } of screens) {
      useOnboardingDraftStore.setState({ introSeen })
      await act(() => { tree = create(<View style={{ width, height }}><GuidedOnboardingFlow {...props()} onContinueWhat={noop} /></View>) as GeometryTree })
      if (after) await act(() => { after() })
      const boxes = measureSafeArea(tree!.toJSON(), (host) => {
        if (host.type === 'ScrollView') return 'free-area'
        return host.props.testID === `question-flow-step-${step}` ? 'block' : undefined
      }, { width, height })
      const free = boxes.get('free-area')!
      const block = boxes.get('block')!
      const overflow = Math.max(0, Math.round(block.bottom - block.top + 32 - (free.bottom - free.top)))
      measured.push(`${name}: overflow ${overflow} px (block ${Math.round(block.bottom - block.top)}, area ${Math.round(free.bottom - free.top)})`)
      expect(overflow, `${name} scrolls`).toBe(0)
      expect(tree!.root.findAll((node) => node.type === OrbitMascot).map((node) => node.props.size), `${name} mascots`).toEqual([48])
      const cards = tree!.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'option-card')
      const icons = tree!.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'option-card-leading')
      expect(icons.length, `${name} option icons`).toBe(cards.length)
      await act(() => tree!.unmount()); tree = null
    }
    if (process.env.MEASURE) process.stdout.write(`Measured mobile ${language} ${width}x${height}: ${measured.join(', ')}\n`)
  })
})
