import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUseGuidedHabitFlow, type GuidedHabitFlowForm, type GuidedHabitFlowHelpers, type GuidedHabitFlowOptions } from '../hooks/guided-habit-flow-core'

const useFlow = createUseGuidedHabitFlow({ useState, useEffect, useMemo, useCallback, useRef })
const unused = async (): Promise<never> => { throw new Error('unused') }

function mount(overrides: Partial<Pick<GuidedHabitFlowOptions, 'isOnline' | 'readPhrase' | 'applySchedule'>> = {}) {
  const values: Record<string, unknown> = { title: '', dueDate: '', dueTime: '', dueEndTime: '', itemType: 'task', isGeneral: false, isFlexible: false, days: [], monthDays: [], emoji: '', scheduledReminders: [], repeatReminder: null }
  let zone: string | undefined
  let render = () => {}
  const write = (change: Record<string, unknown>) => { Object.assign(values, change); render() }
  const form = { getValues: () => values, setField: (field: string, value: unknown) => write({ [field]: value }) } as unknown as GuidedHabitFlowForm
  const helpers: GuidedHabitFlowHelpers = { isGeneral: false, toggleDay: vi.fn(), chooseItemType: (itemType) => write({ itemType }), setOneTime: () => write({ isGeneral: false, frequencyUnit: undefined }), setRecurring: vi.fn(), setFlexible: vi.fn(), setGeneral: vi.fn(), backendFocusRequest: 0, backendFocusField: undefined }
  let flow!: ReturnType<typeof useFlow>
  function Probe() {
    const [, setVersion] = useState(0)
    render = () => setVersion((version) => version + 1)
    flow = useFlow({ mode: 'create', lockedGeneral: null, locale: 'en', timeZone: zone, isOnline: false, helpers, form, readPhrase: async () => null, applySchedule: () => true, interpretDate: unused, atOrbitLimit: false, watched: values as never, ...overrides })
    return null
  }
  void act(() => { create(createElement(Probe)) })
  return { values, write, get flow() { return flow }, loadProfile: () => { zone = 'Pacific/Auckland'; void act(() => render()) } }
}

describe('guided habit flow before the account time zone is known', () => {
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.useFakeTimers({ now: new Date('2026-11-25T12:00:00Z'), toFake: ['Date'] }) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('writes no day from the device zone for the Today answer', () => {
    const mounted = mount()
    void act(() => mounted.flow.answerWhen('today'))
    expect(mounted.values.dueDate).toBe('')
    expect(mounted.flow.answers.when).toBe(false)
    expect(mounted.flow.today).toBeNull()
  })

  it('does not refuse typed words as unreadable', () => {
    const mounted = mount()
    let refusal: unknown = 'unset'
    void act(() => { refusal = mounted.flow.readWhenWords('tomorrow') })
    expect(refusal).not.toBe('unresolved')
    expect(mounted.values.dueDate).toBe('')
    expect(mounted.flow.previewWhenWords('every day')).toBeNull()
  })

  it('writes the date of the phrase once the profile loads', async () => {
    const mounted = mount()
    void act(() => mounted.flow.changeTitle('Dentist on the 30th'))
    mounted.loadProfile()
    await act(() => mounted.flow.leavePhrase())
    expect(mounted.values.dueDate).toBe('2026-11-30')
  })

  it('writes the account day for Today once the zone arrives', () => {
    const mounted = mount()
    mounted.loadProfile()
    void act(() => mounted.flow.answerWhen('today'))
    expect(mounted.values.dueDate).toBe('2026-11-26')
  })

  it('keeps a calendar date picked before the zone arrives', () => {
    const mounted = mount()
    void act(() => mounted.flow.changeTitle('Dentist on the 30th'))
    void act(() => mounted.flow.chooseDate('2026-12-04'))
    mounted.loadProfile()
    expect(mounted.values.dueDate).toBe('2026-12-04')
  })

  it('keeps the phrase date when the free read answers after the zone arrives', async () => {
    let arrive!: () => void
    const applySchedule = vi.fn(() => true)
    const mounted = mount({
      isOnline: true,
      applySchedule,
      readPhrase: () => new Promise((resolve) => { arrive = () => resolve({ read: true, emoji: null, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }) }),
    })
    void act(() => mounted.flow.changeTitle('Dentist on the 30th'))
    await act(async () => { void mounted.flow.leavePhrase() })
    mounted.loadProfile()
    await act(async () => { arrive() })
    expect(mounted.values).toMatchObject({ itemType: 'task', dueDate: '2026-11-30' })
    expect(applySchedule).toHaveBeenCalledWith(expect.objectContaining({ mode: 'oneTime' }), expect.objectContaining({ cadence: false }))
    expect(mounted.flow.current.step).toBe('time')
  })

  it('gives a repeat with no start the account day once the zone arrives', async () => {
    const mounted = mount()
    void act(() => mounted.write({ title: 'stretch', itemType: 'habit', frequencyUnit: 'Day' }))
    await act(() => mounted.flow.leavePhrase())
    expect(mounted.values.dueDate).toBe('')
    mounted.loadProfile()
    expect(mounted.values.dueDate).toBe('2026-11-26')
  })
})
