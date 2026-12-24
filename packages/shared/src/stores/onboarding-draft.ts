import { createGoalRequestSchema, type CreateGoalRequest } from '../types/goal'
import {
  applyOnboardingFirstLogSchema,
  applyOnboardingHabitSchema,
  type ApplyOnboardingFirstLog,
  type ApplyOnboardingHabit,
  type ApplyOnboardingRequest,
} from '../types/onboarding'
import { formatAPIDate } from '../utils/dates'
import { isRecord } from '../utils/is-record'

export const ONBOARDING_DRAFT_STORAGE_VERSION = 3

type OnboardingDraftSet = (
  partial:
    | Partial<OnboardingDraftState>
    | ((state: OnboardingDraftState) => Partial<OnboardingDraftState>),
  replace?: false,
) => void

type BufferedHabitInput = ApplyOnboardingHabit & { monthDays?: number[] }

type OnboardingDraftGet = () => OnboardingDraftState

export type OnboardingWeekStartDay = 0 | 1

export interface PersistedOnboardingDraft {
  accountKey?: string | null
  habits: ApplyOnboardingHabit[]
  firstLog: ApplyOnboardingFirstLog | null
  goal: CreateGoalRequest | null
  weekStartDay: OnboardingWeekStartDay | null
  onboardingLocallyDone: boolean
  pushPermissionGranted: boolean
  pushRegistrationFailed: boolean
  /** The intro of the guided onboarding showed once on this install. It never shows again here, for any account. A draft stored before the intro existed has no value. */
  introSeen?: boolean
}

export interface OnboardingDraftState extends PersistedOnboardingDraft {
  accountKey: string | null
  introSeen: boolean
  setAccountScope: (accountKey: string | null, preserveAnonymousDraft?: boolean) => void
  bufferHabit: (habit: BufferedHabitInput) => number
  replaceHabit: (habitIndex: number, habit: BufferedHabitInput) => void
  bufferFirstLog: (habitIndex: number, date: string) => void
  bufferGoal: (goal: CreateGoalRequest | null) => void
  bufferWeekStartDay: (day: OnboardingWeekStartDay) => void
  markOnboardingLocallyDone: () => void
  markPushPermissionGranted: () => void
  markPushRegistrationFailed: () => void
  markIntroSeen: () => void
  hasPendingAnswers: () => boolean
  buildApplyPayload: () => ApplyOnboardingRequest
  reset: () => void
}

function createInitialDraft(): PersistedOnboardingDraft & { accountKey: string | null; introSeen: boolean } {
  return {
    accountKey: null,
    habits: [],
    firstLog: null,
    goal: null,
    weekStartDay: null,
    onboardingLocallyDone: false,
    pushPermissionGranted: false,
    pushRegistrationFailed: false,
    introSeen: false,
  }
}

export function getPersistedOnboardingDraft(
  state: OnboardingDraftState,
): PersistedOnboardingDraft {
  return {
    accountKey: state.accountKey,
    habits: state.habits.map((habit) => ({ ...habit })),
    firstLog: state.firstLog ? { ...state.firstLog } : null,
    goal: state.goal ? { ...state.goal } : null,
    weekStartDay: state.weekStartDay,
    onboardingLocallyDone: state.onboardingLocallyDone,
    pushPermissionGranted: state.pushPermissionGranted,
    pushRegistrationFailed: state.pushRegistrationFailed,
    introSeen: state.introSeen,
  }
}

export function migrateOnboardingDraft(
  persistedState: unknown,
): PersistedOnboardingDraft & { accountKey: string | null; introSeen: boolean } {
  const initial = createInitialDraft()
  if (!isRecord(persistedState)) return initial

  const habits = Array.isArray(persistedState.habits)
    ? persistedState.habits.flatMap((habit) => {
        const parsed = applyOnboardingHabitSchema.safeParse(habit)
        return parsed.success ? [parsed.data] : []
      })
    : []
  const firstLogResult = applyOnboardingFirstLogSchema.safeParse(persistedState.firstLog)
  const goalResult = createGoalRequestSchema.safeParse(persistedState.goal)

  return {
    accountKey: typeof persistedState.accountKey === 'string' ? persistedState.accountKey : null,
    habits,
    firstLog: firstLogResult.success ? firstLogResult.data : null,
    goal: goalResult.success ? goalResult.data : null,
    weekStartDay:
      persistedState.weekStartDay === 0 || persistedState.weekStartDay === 1
        ? persistedState.weekStartDay
        : null,
    onboardingLocallyDone: persistedState.onboardingLocallyDone === true,
    pushPermissionGranted: persistedState.pushPermissionGranted === true,
    pushRegistrationFailed: persistedState.pushRegistrationFailed === true,
    introSeen: persistedState.introSeen === true,
  }
}

/**
 * The draft a rehydration gives the store. The answers of another account are dropped. The facts of this install
 * stay for every account: onboarding ended here, and the intro showed here.
 */
export function mergeOnboardingDraft(
  persisted: unknown,
  current: Pick<OnboardingDraftState, 'onboardingLocallyDone' | 'introSeen'>,
  accountId: string | null,
): PersistedOnboardingDraft & { accountKey: string | null; introSeen: boolean } {
  const draft = migrateOnboardingDraft(persisted)
  const answers = accountId !== null && draft.accountKey !== accountId ? createInitialDraft() : draft
  return {
    ...answers,
    onboardingLocallyDone: current.onboardingLocallyDone || draft.onboardingLocallyDone || accountId !== null,
    introSeen: current.introSeen || draft.introSeen,
  }
}

export function buildApplyOnboardingPayload(
  draft: PersistedOnboardingDraft,
): ApplyOnboardingRequest {
  return {
    habits: draft.habits.map((habit) => ({ ...habit })),
    ...(draft.firstLog ? { firstLog: { ...draft.firstLog } } : {}),
    ...(draft.goal ? { goal: { ...draft.goal } } : {}),
    ...(draft.weekStartDay !== null ? { weekStartDay: draft.weekStartDay } : {}),
  }
}

// WHY: The apply endpoint takes no days of the month, and a monthly habit repeats on the day of its due date. https://github.com/orbit-habits/orbit-api/blob/main/src/Orbit.Application/Profile/Commands/ApplyOnboardingCommand.cs
function toBufferedHabit({ monthDays, ...habit }: BufferedHabitInput, today: Date): ApplyOnboardingHabit {
  if (!monthDays?.length) return habit
  const next = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  while (!monthDays.includes(next.getDate())) next.setDate(next.getDate() + 1)
  return { ...habit, dueDate: formatAPIDate(next) }
}

export function createOnboardingDraftState(
  set: OnboardingDraftSet,
  get: OnboardingDraftGet,
): OnboardingDraftState {
  return {
    ...createInitialDraft(),

    setAccountScope: (accountKey, preserveAnonymousDraft = false) => set((state) => {
      const onboardingLocallyDone = state.onboardingLocallyDone || accountKey !== null
      if (state.accountKey === accountKey) return { onboardingLocallyDone }
      if (state.accountKey === null && accountKey !== null && preserveAnonymousDraft) {
        return { accountKey, onboardingLocallyDone }
      }
      return { ...createInitialDraft(), accountKey, onboardingLocallyDone, introSeen: state.introSeen }
    }),

    bufferHabit: (habit) => {
      const index = get().habits.length
      set((state) => ({ habits: [...state.habits, toBufferedHabit(habit, new Date())] }))
      return index
    },

    replaceHabit: (habitIndex, habit) =>
      set((state) => ({
        habits: state.habits.map((current, index) =>
          index === habitIndex ? toBufferedHabit(habit, new Date()) : current,
        ),
      })),

    bufferFirstLog: (habitIndex, date) => set({ firstLog: { habitIndex, date } }),

    bufferGoal: (goal) => set({ goal: goal ? { ...goal } : null }),

    bufferWeekStartDay: (day) => set({ weekStartDay: day }),


    markOnboardingLocallyDone: () => set({ onboardingLocallyDone: true }),

    markPushPermissionGranted: () => set({ pushPermissionGranted: true, pushRegistrationFailed: false }),

    markPushRegistrationFailed: () => set({ pushRegistrationFailed: true }),

    markIntroSeen: () => set({ introSeen: true }),

    hasPendingAnswers: () => {
      const state = get()
      return (
        state.habits.length > 0 ||
        state.goal !== null ||
        state.firstLog !== null ||
        state.weekStartDay !== null ||
        state.pushPermissionGranted
      )
    },

    buildApplyPayload: () => buildApplyOnboardingPayload(getPersistedOnboardingDraft(get())),

    reset: () => set((state) => ({
      ...createInitialDraft(),
      onboardingLocallyDone: state.onboardingLocallyDone,
      introSeen: state.introSeen,
    })),
  }
}
