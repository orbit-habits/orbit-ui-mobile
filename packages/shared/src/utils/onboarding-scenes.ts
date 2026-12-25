import type { SceneSpec } from '../contracts/kit'
import type { OnboardingIntroScreen, OnboardingQuestionStep } from './onboarding-guided'

const STARTER_OBJECTS = ['glass', 'shoe', 'book', 'house'] as const

const withObject = (object: string | undefined, act: SceneSpec): SceneSpec => ({ act: object ? 'prize' : 'system', options: object ? { target: 'sky', name: object, with: [act] } : { target: 'sky', size: 1.4, with: [act] }, flip: true })
const guide = (object: string | undefined, looks: readonly unknown[] = []): SceneSpec => ({ act: 'guide', options: { target: 'sky', name: object ?? '', looks } })

export const ONBOARDING_WHAT_SCENE: SceneSpec = { act: 'system', options: { target: 'sky', size: 1.4, with: STARTER_OBJECTS.map((name, n) => ({ act: 'thing', options: { target: 'thing', name, n, size: 1.15, yaw: -0.3 } })) } }

export const ONBOARDING_INTRO_SCENES: Record<OnboardingIntroScreen, SceneSpec> = {
  talk: { act: 'hello', options: { target: 'sky', size: 2.2, fy: 0.9 } },
  routine: { act: 'line', options: { target: 'sky' } },
  restart: { act: 'lift', options: { target: 'sky' } },
}

/** The scene of a step that shows the sentence of the habit, with the object of the habit when there is one. */
export function onboardingStepScene(view: Exclude<OnboardingQuestionStep, 'what' | 'remind'>, object: string | undefined): SceneSpec {
  switch (view) {
    case 'mode': return guide(object, [['answer', 0.4, 0.5, 0], ['answer', 0.4, 0.5, 2]])
    case 'days': return withObject(object, { act: 'walk', options: { target: 'week-day', size: 0.42, high: 0.8, beat: 1.1 } })
    case 'quantity': return guide(object, [['answer', 0.5, 0.5, 0]])
    case 'interval': return guide(object, [['answer', 0.5, 0.5, 1]])
    case 'time': return withObject(object, { act: 'perch', options: { target: 'ruler-now', x: 0.5, size: 0.5 } })
    case 'summary': return object ? { act: 'beside', options: { target: 'sky', name: object, thing: 2.3, size: 1.35 } } : guide(undefined)
  }
}
