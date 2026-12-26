import { createElement, useEffect, useRef, useState } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUseGuidedOnboardingSteps, type GuidedOnboardingSteps } from '../hooks/guided-onboarding-steps-core'
import { changeOnboardingScheduleMode, ONBOARDING_WHAT_STEP, ONBOARDING_WHEN_STEP, toggleOnboardingScheduleDay, type OnboardingSchedule } from '../utils/onboarding'

const useGuidedOnboardingSteps = createUseGuidedOnboardingSteps({ useState, useRef, useEffect })
const OPEN: OnboardingSchedule = { frequencyUnit: null, frequencyQuantity: null, intervalWeeks: 1, days: [], isGeneral: true, isFlexible: false, dueTime: '' }
const markIntroSeen = vi.fn()
const onBack = vi.fn()
const onSkip = vi.fn()
const onContinueWithout = vi.fn()

function mountSteps(step: number, { introSeen = true, needsCadence = false, skips = true } = {}) {
  let steps!: GuidedOnboardingSteps
  let schedule!: OnboardingSchedule
  let setSchedule!: (next: OnboardingSchedule) => void
  let setSentence!: (next: string) => void
  function StepsProbe(props: { step: number }) {
    const [current, setCurrent] = useState(OPEN)
    const [sentence, changeSentence] = useState('Read')
    setSentence = changeSentence
    schedule = current
    setSchedule = setCurrent
    steps = useGuidedOnboardingSteps({
      step: props.step, phraseReads: 0, proposed: false, sentence, schedule: current,
      readIntroSeen: () => introSeen, readNeedsCadence: () => needsCadence, markIntroSeen,
      onMode: (mode) => setCurrent((now) => changeOnboardingScheduleMode(now, mode)),
      onTime: (dueTime) => setCurrent((now) => ({ ...now, dueTime })),
      onBack, onSkip: skips ? onSkip : undefined, onContinueWithout,
    })
    return null
  }
  let tree!: ReturnType<typeof create>
  void act(() => { tree = create(createElement(StepsProbe, { step })) })
  return {
    get steps() { return steps },
    get schedule() { return schedule },
    moveTo: (next: number) => { void act(() => tree.update(createElement(StepsProbe, { step: next }))) },
    run: (action: (now: GuidedOnboardingSteps) => void) => { void act(() => action(steps)) },
    write: (sentence: string) => { void act(() => setSentence(sentence)) },
    chooseTime: (dueTime: string) => { void act(() => setSchedule({ ...schedule, dueTime })) },
    chooseDay: (day: string) => { void act(() => setSchedule(toggleOnboardingScheduleDay(schedule, day))) },
  }
}

describe('shared guided onboarding steps', () => {
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.clearAllMocks() })
  afterEach(() => vi.unstubAllGlobals())

  it('walks the intro in order, then marks it as seen and opens the phrase', () => {
    const mounted = mountSteps(ONBOARDING_WHAT_STEP, { introSeen: false })
    expect(mounted.steps).toMatchObject({ view: 'talk', progress: { position: 1, total: 1 }, back: undefined })
    mounted.run((steps) => steps.nextIntro('talk'))
    mounted.run((steps) => steps.nextIntro('routine'))
    expect(mounted.steps.view).toBe('restart')
    expect(markIntroSeen).not.toHaveBeenCalled()
    mounted.run((steps) => steps.nextIntro('restart'))
    expect(mounted.steps.view).toBe('what')
    expect(markIntroSeen).toHaveBeenCalledTimes(1)
  })

  it('asks the repeat, its details and the time, and goes back over the same steps', () => {
    const mounted = mountSteps(ONBOARDING_WHAT_STEP, { needsCadence: true })
    mounted.moveTo(ONBOARDING_WHEN_STEP)
    mounted.run((steps) => steps.answerMode('flexible'))
    expect(mounted.steps).toMatchObject({ view: 'quantity', progress: { position: 3, total: 6 } })
    mounted.run((steps) => steps.answered('quantity'))
    expect(mounted.steps.view).toBe('time')
    mounted.run((steps) => steps.toSummary())
    expect(mounted.steps.view).toBe('summary')
    mounted.run((steps) => steps.back?.())
    expect(mounted.steps.view).toBe('time')
    mounted.run((steps) => steps.back?.())
    mounted.run((steps) => steps.back?.())
    expect(mounted.steps.view).toBe('mode')
    mounted.run((steps) => steps.back?.())
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('returns to the summary after an answer that the sentence opened', () => {
    const mounted = mountSteps(ONBOARDING_WHEN_STEP)
    mounted.chooseDay('Monday')
    mounted.run((steps) => steps.open('days'))
    expect(mounted.steps.view).toBe('days')
    mounted.run((steps) => steps.answered('days'))
    expect(mounted.steps.view).toBe('summary')
  })

  it('gives an open time question its hour once, and keeps the choice of no time', () => {
    const mounted = mountSteps(ONBOARDING_WHAT_STEP, { needsCadence: true })
    mounted.moveTo(ONBOARDING_WHEN_STEP)
    mounted.run((steps) => steps.answerMode('oneTime'))
    expect(mounted.steps.view).toBe('time')
    expect(mounted.schedule.dueTime).toBe('08:00')
    mounted.chooseTime('')
    expect(mounted.schedule.dueTime).toBe('')
    mounted.run((steps) => steps.toSummary())
    mounted.run((steps) => steps.back?.())
    expect(mounted.steps.view).toBe('time')
    expect(mounted.schedule.dueTime).toBe('')
    mounted.run((steps) => steps.toSummary())
    expect(mounted.schedule.dueTime).toBe('')
  })

  it('gives the time question of another habit its hour again', () => {
    const mounted = mountSteps(ONBOARDING_WHAT_STEP, { needsCadence: true })
    mounted.moveTo(ONBOARDING_WHEN_STEP)
    mounted.run((steps) => steps.answerMode('oneTime'))
    mounted.chooseTime('')
    mounted.run((steps) => steps.back?.())
    mounted.write('Walk')
    mounted.run((steps) => steps.answerMode('oneTime'))
    expect(mounted.schedule.dueTime).toBe('08:00')
  })

  it('keeps an empty time that the sentence opened', () => {
    const mounted = mountSteps(ONBOARDING_WHEN_STEP)
    mounted.run((steps) => steps.open('time'))
    expect(mounted.schedule.dueTime).toBe('')
  })

  it('leaves the summary with one back after the sentence changed the repeat to one time', () => {
    const mounted = mountSteps(ONBOARDING_WHEN_STEP)
    mounted.run((steps) => steps.open('mode'))
    mounted.run((steps) => steps.answerMode('oneTime'))
    expect(mounted.steps.view).toBe('summary')
    mounted.run((steps) => steps.back?.())
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('closes with the skip, or without a habit when there is no skip', () => {
    mountSteps(ONBOARDING_WHAT_STEP).steps.close()
    expect(onSkip).toHaveBeenCalledTimes(1)
    mountSteps(ONBOARDING_WHAT_STEP, { skips: false }).steps.close()
    expect(onContinueWithout).toHaveBeenCalledTimes(1)
  })
})
