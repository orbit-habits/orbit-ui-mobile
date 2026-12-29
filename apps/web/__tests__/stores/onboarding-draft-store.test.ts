import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { setAccountId } from '@/lib/account-scope'
import { ONBOARDING_DRAFT_STORAGE_VERSION } from '@orbit/shared/stores'
import type { CreateHabitRequest } from '@orbit/shared/types/habit'

const STORAGE_KEY = 'orbit-onboarding-draft'

function habit(title: string): CreateHabitRequest {
  return { title, frequencyUnit: 'Day', frequencyQuantity: 1 }
}

describe('onboarding draft store', () => {
  beforeEach(() => {
    useOnboardingDraftStore.setState(useOnboardingDraftStore.getInitialState())
    globalThis.localStorage.removeItem(STORAGE_KEY)
  })

  describe('the cookie of a finished first use', () => {
    const cookie = () => /(?:^|; )orbit_onboarding_done=([^;]*)/.exec(document.cookie)?.[1]
    beforeEach(() => { document.cookie = 'orbit_onboarding_done=; path=/; max-age=0' })

    it('is written when the first use ends', () => {
      expect(cookie()).toBeUndefined()
      useOnboardingDraftStore.getState().markOnboardingLocallyDone()
      expect(cookie()).toBe('1')
    })

    it('is written when a browser from before the cookie reads its finished draft', async () => {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { onboardingLocallyDone: true }, version: ONBOARDING_DRAFT_STORAGE_VERSION }))
      await useOnboardingDraftStore.persist.rehydrate()
      expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(true)
      expect(cookie()).toBe('1')
    })

    it('marks the first use done in a browser that has the cookie and no saved draft', async () => {
      document.cookie = 'orbit_onboarding_done=1; path=/'
      await useOnboardingDraftStore.persist.rehydrate()
      expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(true)
    })

    it('is not written for a draft of a first use that goes on', async () => {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { introSeen: true }, version: ONBOARDING_DRAFT_STORAGE_VERSION }))
      await useOnboardingDraftStore.persist.rehydrate()
      expect(cookie()).toBeUndefined()
    })
  })

  it('buffers habits and returns their index', () => {
    const store = useOnboardingDraftStore.getState()
    expect(store.bufferHabit(habit('Read'))).toBe(0)
    expect(store.bufferHabit(habit('Run'))).toBe(1)
    expect(useOnboardingDraftStore.getState().habits).toHaveLength(2)
  })

  it('reports pending answers once anything is buffered', () => {
    expect(useOnboardingDraftStore.getState().hasPendingAnswers()).toBe(false)
    useOnboardingDraftStore.setState({ weekStartDay: 0 })
    expect(useOnboardingDraftStore.getState().hasPendingAnswers()).toBe(true)
  })

  it('builds an apply payload from every buffered answer', () => {
    const store = useOnboardingDraftStore.getState()
    const index = store.bufferHabit(habit('Meditate'))
    useOnboardingDraftStore.setState({
      firstLog: { habitIndex: index, date: '2026-07-05' },
      goal: { title: 'Run 100km', targetValue: 100, unit: 'km' },
      weekStartDay: 1,
    })

    const payload = useOnboardingDraftStore.getState().buildApplyPayload()
    expect(payload.habits).toHaveLength(1)
    expect(payload.firstLog).toEqual({ habitIndex: 0, date: '2026-07-05' })
    expect(payload.goal?.title).toBe('Run 100km')
    expect(payload.weekStartDay).toBe(1)
    expect(payload).not.toHaveProperty('colorScheme')
  })

  it('persists buffered answers to localStorage', () => {
    useOnboardingDraftStore.getState().bufferHabit(habit('Stretch'))
    const raw = globalThis.localStorage.getItem(STORAGE_KEY)
    expect(raw).toBeTruthy()
    expect(raw).toContain('Stretch')
  })

  it('rehydrates buffered answers from a persisted snapshot', async () => {
    globalThis.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: {
          step: 2,
          habits: [habit('Journal')],
          firstLog: null,
          goal: null,
          weekStartDay: 1,
          colorScheme: null,
          onboardingLocallyDone: true,
        },
        version: 1,
      }),
    )

    await useOnboardingDraftStore.persist.rehydrate()

    const state = useOnboardingDraftStore.getState()
    expect(state.habits).toHaveLength(1)
    expect(state.onboardingLocallyDone).toBe(true)
    expect(state.hasPendingAnswers()).toBe(true)
  })

  describe('a snapshot another account stored on this install', () => {
    afterEach(() => setAccountId(null))

    it('drops the answers of that account and keeps the intro as seen', async () => {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        state: { accountKey: 'account-a', habits: [habit('Journal')], firstLog: null, goal: null, weekStartDay: 1, onboardingLocallyDone: false, introSeen: true },
        version: ONBOARDING_DRAFT_STORAGE_VERSION,
      }))
      setAccountId('account-b')

      await useOnboardingDraftStore.persist.rehydrate()

      expect(useOnboardingDraftStore.getState()).toMatchObject({ accountKey: null, habits: [], weekStartDay: null, onboardingLocallyDone: true, introSeen: true })
    })

    it('keeps an intro this session already showed when the snapshot has none', async () => {
      setAccountId('account-b')
      useOnboardingDraftStore.setState({ introSeen: true })
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        state: { accountKey: 'account-a', habits: [habit('Journal')], firstLog: null, goal: null, weekStartDay: null, onboardingLocallyDone: false },
        version: ONBOARDING_DRAFT_STORAGE_VERSION,
      }))

      await useOnboardingDraftStore.persist.rehydrate()

      expect(useOnboardingDraftStore.getState()).toMatchObject({ habits: [], introSeen: true })
    })
  })

  it('clears every answer on reset', () => {
    const store = useOnboardingDraftStore.getState()
    store.bufferHabit(habit('Walk'))
    store.markOnboardingLocallyDone()
    store.reset()

    const state = useOnboardingDraftStore.getState()
    expect(state.habits).toHaveLength(0)
    expect(state.onboardingLocallyDone).toBe(true)
    expect(state.hasPendingAnswers()).toBe(false)
  })
})
