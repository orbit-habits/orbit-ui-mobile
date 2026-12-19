import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUseGuidedHabitFlow, type GuidedHabitFlowForm, type GuidedHabitFlowHelpers, type GuidedHabitFlowOptions } from '../hooks/guided-habit-flow-core'
import type { HabitPhraseReadResponse } from '../types/habit'

const useGuidedHabitFlow = createUseGuidedHabitFlow({ useState, useEffect, useMemo, useCallback, useRef })
const DAILY_AT_SEVEN: HabitPhraseReadResponse = { read: true, emoji: null, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] }

type Values = ReturnType<GuidedHabitFlowForm['getValues']>
const unusedInterpretDate: GuidedHabitFlowOptions['interpretDate'] = async () => { throw new Error('The Orbit date read is not under test.') }

function mountFlow(readPhrase: GuidedHabitFlowOptions['readPhrase'], opening: Partial<Values> = {}) {
  const values: Values = { title: '', dueDate: '', dueTime: '', frequencyUnit: undefined, isFlexible: false, isGeneral: false, itemType: 'task', emoji: '', ...opening }
  let render = () => {}
  const write = (change: Partial<Values>) => { Object.assign(values, change); render() }
  const form: GuidedHabitFlowForm = { getValues: () => values, setField: (field, value) => write({ [field]: value }) }
  const helpers: GuidedHabitFlowHelpers = {
    isGeneral: false, toggleDay: vi.fn(), chooseItemType: (itemType) => write({ itemType }), setOneTime: () => write({ frequencyUnit: undefined }),
    setRecurring: () => {}, setFlexible: () => {}, setGeneral: () => {}, backendFocusRequest: 0, backendFocusField: undefined,
  }
  const applySchedule: GuidedHabitFlowOptions['applySchedule'] = (patch) => {
    write({ frequencyUnit: patch.mode === 'oneTime' ? undefined : patch.frequencyUnit ?? undefined, dueTime: patch.dueTime ?? values.dueTime })
    return true
  }
  let flow!: ReturnType<typeof useGuidedHabitFlow>
  function FlowProbe() {
    const [, setVersion] = useState(0)
    render = () => setVersion((version) => version + 1)
    flow = useGuidedHabitFlow({
      mode: 'create', lockedGeneral: null, locale: 'en', timeZone: 'UTC', isOnline: true, helpers, form, readPhrase, applySchedule, interpretDate: unusedInterpretDate, atOrbitLimit: false,
      watched: { title: values.title, itemType: values.itemType, dueDate: values.dueDate, dueTime: values.dueTime, frequencyUnit: values.frequencyUnit, isFlexible: values.isFlexible },
    })
    return null
  }
  let tree!: ReturnType<typeof create>
  void act(() => { tree = create(createElement(FlowProbe)) })
  return { values, helpers, get flow() { return flow }, unmount: () => { void act(() => tree.unmount()) } }
}

function deferredRead() {
  const open: Array<(response: HabitPhraseReadResponse | null) => void> = []
  const readPhrase = vi.fn<GuidedHabitFlowOptions['readPhrase']>(() => new Promise((resolve) => { open.push(resolve) }))
  return { readPhrase, arrive: (response: HabitPhraseReadResponse | null) => open.at(-1)!(response), arriveFirst: (response: HabitPhraseReadResponse | null) => open[0]!(response) }
}

describe('shared guided habit flow', () => {
  beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
  afterEach(() => vi.unstubAllGlobals())

  it('applies a read with the type the person set while it ran, never the type at the press', async () => {
    const read = deferredRead()
    const mounted = mountFlow(read.readPhrase)
    void act(() => mounted.flow.changeTitle('water the plants'))
    await act(async () => { void mounted.flow.leavePhrase() })
    expect(read.readPhrase).toHaveBeenCalledTimes(1)
    expect(mounted.flow.reading).toBe(true)
    void act(() => mounted.flow.markTypeDeliberate('task'))
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(mounted.flow.reading).toBe(false)
    expect(mounted.values).toMatchObject({ itemType: 'task', frequencyUnit: undefined, dueTime: '07:00' })
    expect(mounted.flow.current.step).not.toBe('what')
    mounted.unmount()
  })

  describe('a press on Continue never waits for the read', () => {
    async function leaveWithOpenRead() {
      const read = deferredRead()
      const mounted = mountFlow(read.readPhrase)
      void act(() => mounted.flow.changeTitle('water the plants'))
      await act(async () => { void mounted.flow.leavePhrase(); void mounted.flow.leavePhrase() })
      return { mounted, read }
    }

    it('opens the When at once with a read that never answers, and two presses start one read', async () => {
      const { mounted, read } = await leaveWithOpenRead()
      expect(read.readPhrase).toHaveBeenCalledTimes(1)
      expect(mounted.flow).toMatchObject({ current: { step: 'when' }, reading: true, awaitsProposal: true })
      mounted.unmount()
    })

    it('proposes the late repeat and time on an untouched When, starts the repeat and keeps the step', async () => {
      const { mounted, read } = await leaveWithOpenRead()
      await act(async () => { read.arrive(DAILY_AT_SEVEN) })
      expect(mounted.flow).toMatchObject({ current: { step: 'when' }, proposals: { schedule: true, time: true }, reading: false, awaitsProposal: true })
      expect(mounted.values.dueDate).not.toBe('')
      void act(() => mounted.flow.keepProposedWhen())
      expect(mounted.flow).toMatchObject({ current: { step: 'time' }, awaitsProposal: false })
      mounted.unmount()
    })

    it.each<[string, (mounted: ReturnType<typeof mountFlow>) => void, Partial<Values>, { schedule: boolean; time: boolean }]>([
      ['typed words in the When', ({ flow }) => { flow.previewWhenWords('fri') }, { frequencyUnit: undefined, dueTime: '07:00' }, { schedule: false, time: true }],
      ['answered the When', ({ flow }) => flow.answerWhen('today'), { itemType: 'task', frequencyUnit: undefined, dueTime: '07:00' }, { schedule: false, time: true }],
      ['typed part of a time', ({ flow }) => flow.touchTime(), { frequencyUnit: 'Day', dueTime: '' }, { schedule: true, time: false }],
    ])('changes no answer when the person %s before the read arrives', async (_name, answer, values, proposals) => {
      const { mounted, read } = await leaveWithOpenRead()
      void act(() => answer(mounted))
      const { step } = mounted.flow.current
      await act(async () => { read.arrive(DAILY_AT_SEVEN) })
      expect(mounted.values).toMatchObject(values)
      expect(mounted.flow.proposals).toMatchObject(proposals)
      expect(mounted.flow.current.step).toBe(step)
      mounted.unmount()
    })

    it('drops the read of an old title and keeps the newer read open', async () => {
      const { mounted, read } = await leaveWithOpenRead()
      void act(() => { mounted.flow.back(); mounted.flow.changeTitle('call John') })
      await act(async () => { void mounted.flow.leavePhrase() })
      expect(read.readPhrase).toHaveBeenCalledTimes(2)
      await act(async () => { read.arriveFirst(DAILY_AT_SEVEN) })
      expect(mounted.values.frequencyUnit).toBeUndefined()
      expect(mounted.flow).toMatchObject({ reading: true, proposals: { schedule: false, time: false } })
      mounted.unmount()
    })
  })

  it('drops the emoji of a read that arrives after the person changed the phrase', async () => {
    const read = deferredRead()
    const mounted = mountFlow(read.readPhrase)
    void act(() => mounted.flow.changeTitle('water the plants'))
    await act(async () => { void mounted.flow.suggestEmoji() })
    void act(() => mounted.flow.changeTitle('call John'))
    await act(async () => { read.arrive({ ...DAILY_AT_SEVEN, emoji: '🪴' }) })
    expect(mounted.values.emoji).toBe('')
    expect(mounted.flow.proposals.emoji).toBe(false)
    mounted.unmount()
  })

  it('keeps the emoji the person picks while Orbit suggests one', async () => {
    const read = deferredRead()
    const mounted = mountFlow(read.readPhrase)
    void act(() => mounted.flow.changeTitle('water the plants'))
    await act(async () => { void mounted.flow.suggestEmoji() })
    void act(() => mounted.flow.chooseEmoji('🎸'))
    await act(async () => { read.arrive({ ...DAILY_AT_SEVEN, emoji: '🪴' }) })
    expect(mounted.values.emoji).toBe('🎸')
    expect(mounted.flow.proposals.emoji).toBe(false)
    mounted.unmount()
  })

  type ScheduleController = ReturnType<typeof mountFlow>['flow']['controller']
  it.each<[string, (controller: ScheduleController) => void, (mounted: ReturnType<typeof mountFlow>) => void]>([
    ['a repeat', (controller) => controller.setRecurrence({ unit: 'Week', quantity: 1, days: ['Monday'], monthDays: [], flexible: false, intervalWeeks: 1 }), ({ values }) => expect(values).toMatchObject({ frequencyUnit: 'Week', days: ['Monday'] })],
    ['a week day', (controller) => controller.toggleDay('Monday', false, []), ({ helpers }) => expect(helpers.toggleDay).toHaveBeenCalledWith('Monday', false)],
    ['a month day', (controller) => controller.toggleMonthDay(15, 1, []), ({ values }) => expect(values.monthDays).toEqual([1, 15])],
    ['a count in each week', (controller) => controller.setQuantity(3), ({ values }) => expect(values).toMatchObject({ frequencyUnit: 'Week', frequencyQuantity: 3 })],
    ['a week interval', (controller) => controller.setIntervalWeeks(2), ({ values }) => expect(values).toMatchObject({ frequencyUnit: 'Day', intervalWeeks: 2 })],
  ])('answers the When and drops the proposed repeat when the person sets %s', async (_name, change, written) => {
    const read = deferredRead()
    const mounted = mountFlow(read.readPhrase)
    void act(() => mounted.flow.changeTitle('water the plants'))
    await act(async () => { void mounted.flow.leavePhrase() })
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(mounted.flow.proposals.schedule).toBe(true)
    expect(mounted.flow.answers.when).toBe(false)
    void act(() => change(mounted.flow.controller))
    expect(mounted.flow.proposals.schedule).toBe(false)
    expect(mounted.flow.answers.when).toBe(true)
    written(mounted)
    mounted.unmount()
  })

  it('sets a daily repeat under a week interval when the item has no repeat yet', () => {
    const mounted = mountFlow(deferredRead().readPhrase)
    expect(mounted.values.frequencyUnit).toBeUndefined()
    void act(() => mounted.flow.controller.setIntervalWeeks(3))
    expect(mounted.values).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 3 })
    expect(mounted.flow.answers.when).toBe(true)
    mounted.unmount()
  })
  describe('an AI guess never skips the When or the time step', () => {
    const MONTHLY: HabitPhraseReadResponse = { ...DAILY_AT_SEVEN, frequencyUnit: 'Month', dueTime: null }
    const AT_TEN: HabitPhraseReadResponse = { ...DAILY_AT_SEVEN, frequencyUnit: null, frequencyQuantity: null, dueTime: '10:00' }
    const NO_CADENCE_STEPS = ['what', 'when', 'time', 'summary']

    async function leave(readPhrase: GuidedHabitFlowOptions['readPhrase'], phrase: string, opening: Partial<Values> = {}) {
      const mounted = mountFlow(readPhrase, opening)
      void act(() => mounted.flow.changeTitle(phrase))
      await act(async () => { await mounted.flow.leavePhrase() })
      return mounted
    }

    it('opens the When with the guessed cadence proposed when the phrase gives no cadence', async () => {
      const mounted = await leave(vi.fn(async () => MONTHLY), 'send money to the bank')
      expect(mounted.values.frequencyUnit).toBe('Month')
      expect(mounted.flow.proposals.schedule).toBe(true)
      expect(mounted.flow.current.step).toBe('when')
      expect(mounted.flow.steps).toEqual(NO_CADENCE_STEPS)
      mounted.unmount()
    })

    it('keeps the guessed cadence as the answer with one press, then asks the time', async () => {
      const mounted = await leave(vi.fn(async () => MONTHLY), 'send money to the bank')
      void act(() => mounted.flow.keepProposedWhen())
      expect(mounted.values.frequencyUnit).toBe('Month')
      expect(mounted.flow.proposals.schedule).toBe(false)
      expect(mounted.flow.answers.when).toBe(true)
      expect(mounted.flow.current.step).toBe('time')
      expect(mounted.flow.steps).toEqual(NO_CADENCE_STEPS)
      mounted.unmount()
    })

    it('replaces the guessed cadence when the person presses another option', async () => {
      const mounted = await leave(vi.fn(async () => MONTHLY), 'send money to the bank')
      void act(() => mounted.flow.answerWhen('tomorrow'))
      expect(mounted.values.frequencyUnit).toBeUndefined()
      expect(mounted.flow.proposals.schedule).toBe(false)
      expect(mounted.flow.current.step).toBe('time')
      mounted.unmount()
    })

    it('opens the time step with the guessed time proposed when the phrase gives no time', async () => {
      const mounted = await leave(vi.fn(async () => AT_TEN), 'send money to the bank')
      expect(mounted.flow.current.step).toBe('when')
      void act(() => mounted.flow.answerWhen('today'))
      expect(mounted.flow.current.step).toBe('time')
      expect(mounted.values.dueTime).toBe('10:00')
      expect(mounted.flow.proposals.time).toBe(true)
      expect(mounted.flow.steps).toEqual(NO_CADENCE_STEPS)
      void act(() => mounted.flow.answerTime('10:00'))
      expect(mounted.flow.proposals.time).toBe(false)
      expect(mounted.flow.steps).toEqual(['what', 'when', 'time', 'reminder', 'summary'])
      expect(mounted.flow.current.step).toBe('reminder')
      mounted.unmount()
    })

    it.each<[string, GuidedHabitFlowOptions['readPhrase']]>([
      ['the AI read failed', vi.fn(async () => { throw new Error('offline') })],
      ['the AI read is capped', vi.fn(async () => null)],
    ])('asks the same steps with nothing preselected when %s', async (_name, readPhrase) => {
      const mounted = await leave(readPhrase, 'send money to the bank')
      expect(mounted.values.frequencyUnit).toBeUndefined()
      expect(mounted.flow.proposals).toEqual({ schedule: false, time: false, emoji: false })
      expect(mounted.flow.current.step).toBe('when')
      expect(mounted.flow.steps).toEqual(NO_CADENCE_STEPS)
      mounted.unmount()
    })

    it.each<[string, GuidedHabitFlowOptions['readPhrase']]>([
      ['the AI read guesses a month repeat', vi.fn(async () => MONTHLY)],
      ['the AI read failed', vi.fn(async () => { throw new Error('offline') })],
      ['the AI read is capped', vi.fn(async () => null)],
    ])('asks the When with the same steps when the route gives a date and %s', async (_name, readPhrase) => {
      const mounted = await leave(readPhrase, 'send money to the bank', { dueDate: '2026-11-25' })
      expect(mounted.flow.current.step).toBe('when')
      expect(mounted.flow.steps).toEqual(NO_CADENCE_STEPS)
      expect(mounted.values.dueDate).toBe('2026-11-25')
      mounted.unmount()
    })

    it('keeps the route date as the start day when the person keeps the guessed repeat', async () => {
      const mounted = await leave(vi.fn(async () => MONTHLY), 'send money to the bank', { dueDate: '2026-11-25' })
      void act(() => mounted.flow.keepProposedWhen())
      expect(mounted.values).toMatchObject({ frequencyUnit: 'Month', dueDate: '2026-11-25' })
      expect(mounted.flow.steps).toEqual(NO_CADENCE_STEPS)
      mounted.unmount()
    })

    it.each<[string, GuidedHabitFlowOptions['readPhrase']]>([
      ['with an AI read that guesses another setup', vi.fn(async () => MONTHLY)],
      ['with the AI read failed', vi.fn(async () => { throw new Error('offline') })],
    ])('skips the When and the time step for a phrase that gives both, %s', async (_name, readPhrase) => {
      const mounted = await leave(readPhrase, 'meditate every day at 7am')
      expect(mounted.flow.steps).toEqual(['what', 'reminder', 'summary'])
      expect(mounted.flow.current.step).toBe('reminder')
      mounted.unmount()
    })
  })

})
