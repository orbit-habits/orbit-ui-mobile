import type { CreateHabitRequest } from '../types/habit'

export interface OnboardingActions {
  createHabit: (input: CreateHabitRequest, accountTimezoneDependency?: string) => Promise<{ id: string; title: string }>
  updateHabit: (habitId: string, input: CreateHabitRequest, accountTimezoneDependency?: string) => Promise<void>
  deferPushRegistration: () => void
  recordCompletion: () => Promise<void>
  finishOnboarding: (recorded?: boolean) => Promise<void>
}

export interface OnboardingActionsContextValue {
  actions: OnboardingActions
  isLive: boolean
}

export function createOnboardingActionsContextReaders<
  TContext,
  TValue extends OnboardingActionsContextValue = OnboardingActionsContextValue,
>(
  context: TContext,
  useContext: (ctx: TContext) => TValue | null,
) {
  function useOnboardingActionsContext(): TValue {
    const value = useContext(context)
    if (!value) {
      throw new Error('useOnboardingActions must be used within an OnboardingActionsProvider')
    }
    return value
  }
  return {
    useOnboardingActions: (): OnboardingActions => useOnboardingActionsContext().actions,
    useOnboardingIsLive: (): boolean => useOnboardingActionsContext().isLive,
  }
}

export function createBufferedOnboardingActions(
  getDraftStore: () => {
    bufferHabit: (input: CreateHabitRequest) => number
    replaceHabit: (index: number, input: CreateHabitRequest) => void
    markPushPermissionGranted: () => void
    markOnboardingLocallyDone: () => void
  },
  routeToLogin: () => void,
  markDoneOnRecordCompletion: boolean,
): OnboardingActions {
  return {
    createHabit: (input) => {
      const index = getDraftStore().bufferHabit(input)
      return Promise.resolve({ id: String(index), title: input.title })
    },
    updateHabit: (habitId, input) => {
      getDraftStore().replaceHabit(Number(habitId), input)
      return Promise.resolve()
    },
    deferPushRegistration: () => getDraftStore().markPushPermissionGranted(),
    recordCompletion: () => {
      if (markDoneOnRecordCompletion) getDraftStore().markOnboardingLocallyDone()
      return Promise.resolve()
    },
    finishOnboarding: () => {
      getDraftStore().markOnboardingLocallyDone()
      routeToLogin()
      return Promise.resolve()
    },
  }
}

export function buildOnboardingHabitUpdateData(input: CreateHabitRequest) {
  return {
    ...input,
    isBadHabit: false,
    isGeneral: input.isGeneral ?? false,
    isFlexible: input.isFlexible ?? false,
    dueTime: input.dueTime ?? null,
  }
}
