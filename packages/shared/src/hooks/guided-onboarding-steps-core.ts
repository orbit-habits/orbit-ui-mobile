import { getOnboardingScheduleMode, type OnboardingSchedule, type OnboardingScheduleMode } from '../utils/onboarding'
import { isOnboardingIntroScreen, ONBOARDING_DEFAULT_TIME, ONBOARDING_INTRO_SCREENS, onboardingBackTarget, onboardingGuidedPosition, onboardingModeDetailSteps, onboardingStepAfterAnswer, type OnboardingFlowView, type OnboardingIntroScreen, type OnboardingQuestionStep } from '../utils/onboarding-guided'
import { createUseGuidedOnboardingNavigation, type GuidedOnboardingNavigationInput, type GuidedOnboardingNavigationState } from './guided-onboarding-navigation-core'
import type { StateHook } from './state-adapter'

export interface GuidedOnboardingStepsAdapters {
  useState: StateHook
  useRef: <Value>(initial: Value) => { current: Value }
  useEffect: (effect: () => void, dependencies: readonly unknown[]) => void
}

export interface GuidedOnboardingStepsInput extends GuidedOnboardingNavigationInput {
  /** The words of the habit. */
  sentence: string
  schedule: OnboardingSchedule
  markIntroSeen: () => void
  onMode: (mode: OnboardingScheduleMode) => void
  onTime: (time: string) => void
  onBack?: (() => void) | undefined
  onSkip?: (() => void) | undefined
  onContinueWithout: () => void
}

export interface GuidedOnboardingSteps {
  view: OnboardingFlowView
  go: GuidedOnboardingNavigationState['go']
  progress: { position: number; total: number }
  back: (() => void) | undefined
  close: () => void
  toSummary: () => void
  /** Leaves a detail step of the repeat for the next one, for the time or for the summary. */
  answered: (step: OnboardingQuestionStep) => void
  answerMode: (mode: OnboardingScheduleMode) => void
  leaveIntro: () => void
  nextIntro: (screen: OnboardingIntroScreen) => void
  /** Opens a step from its word in the sentence. */
  open: (step: OnboardingQuestionStep) => void
}

/** The actions of the guided onboarding: what each answer, each back and each word of the sentence opens. */
export function createUseGuidedOnboardingSteps({ useState, useRef, useEffect }: GuidedOnboardingStepsAdapters): (input: GuidedOnboardingStepsInput) => GuidedOnboardingSteps {
  const useGuidedOnboardingNavigation = createUseGuidedOnboardingNavigation({ useState })
  return function useGuidedOnboardingSteps(input: GuidedOnboardingStepsInput): GuidedOnboardingSteps {
    const { navigation, introRun, go, backAction } = useGuidedOnboardingNavigation(input)
    const { view, cadencePath, editing, walking } = navigation
    const { sentence, schedule, markIntroSeen, onMode, onTime } = input
    const toSummary = () => go('summary', 1, { editing: false, walking: false })
    const leaveIntro = () => {
      markIntroSeen()
      go('what', 1)
    }
    const timeSeededFor = useRef<string | null>(null)
    useEffect(() => {
      if (view !== 'time' || editing || timeSeededFor.current === sentence) return
      timeSeededFor.current = sentence
      if (!schedule.dueTime) onTime(ONBOARDING_DEFAULT_TIME)
    }, [view, editing])
    return {
      view,
      go,
      progress: isOnboardingIntroScreen(view) ? { position: 1, total: 1 } : onboardingGuidedPosition(view, cadencePath),
      back: backAction(onboardingBackTarget(navigation, introRun), input.onBack),
      close: input.onSkip ?? input.onContinueWithout,
      toSummary,
      answered: (step) => {
        const next = onboardingStepAfterAnswer(getOnboardingScheduleMode(schedule), step, walking)
        if (next !== 'summary') go(next, 1)
        else if (walking) go('time', 1)
        else toSummary()
      },
      answerMode: (mode) => {
        onMode(mode)
        const steps = onboardingModeDetailSteps(mode)
        if (!editing) go(steps[0] ?? 'time', 1, { walking: true, cadencePath: ['mode', ...steps, 'time'] })
        else if (steps[0]) go(steps[0], 1, { walking: true })
        else toSummary()
      },
      leaveIntro,
      nextIntro: (screen) => {
        const next = ONBOARDING_INTRO_SCREENS[ONBOARDING_INTRO_SCREENS.indexOf(screen) + 1]
        if (next) go(next, 1)
        else leaveIntro()
      },
      open: (step) => go(step, 1, { editing: true, walking: false }),
    }
  }
}
