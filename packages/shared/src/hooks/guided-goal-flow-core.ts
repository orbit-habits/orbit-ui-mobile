import type { GoalType } from '../types/goal'
import { buildGoalTitle } from '../utils/goal-form'
import {
  advanceGoalFlow,
  getGoalFlowStepError,
  goalFlowPosition,
  goalFlowStepOfField,
  goalFlowSteps,
  openGoalFlowStep,
  retreatGoalFlow,
  startGoalFlow,
  type GoalDraftPort,
  type GoalFlowNavigation,
  type GoalFlowOptions,
  type GoalFlowStep,
  type GoalFlowStepError,
  type GoalStepHint,
} from '../utils/goal-flow'
import type { CreateGoalSheetProps, GoalCreationState } from './goal-creation-core'
import type { StateHook } from './state-adapter'

interface GuidedGoalFlowAdapters {
  useState: StateHook
  useMemo: <Value>(calculate: () => Value, dependencies: readonly unknown[]) => Value
}

/** The place of the person in the goal flow, and the moves between its steps. */
export interface GuidedGoalFlowNavigation {
  current: GoalFlowNavigation
  steps: GoalFlowStep[]
  position: { position: number; total: number }
  canGoBack: boolean
  advance: () => void
  back: () => void
  open: (step: GoalFlowStep) => void
}

/** The place of the person in the goal flow. The draft lives in its owner; this holds only the step, the trail and the direction. */
export function createUseGuidedGoalFlow({ useState, useMemo }: GuidedGoalFlowAdapters): (options: GoalFlowOptions) => GuidedGoalFlowNavigation {
  return function useGuidedGoalFlow({ mode, fromHabit }: GoalFlowOptions): GuidedGoalFlowNavigation {
    const steps = useMemo(() => goalFlowSteps({ mode, fromHabit }), [mode, fromHabit])
    const [navigation, setNavigation] = useState(() => startGoalFlow(mode))
    const previous = retreatGoalFlow(navigation, steps)
    return {
      current: navigation,
      steps,
      position: goalFlowPosition(navigation, steps),
      canGoBack: previous !== null,
      advance: () => setNavigation((current) => advanceGoalFlow(current, steps)),
      back: () => { if (previous) setNavigation(previous) },
      open: (step) => setNavigation((current) => openGoalFlowStep(current, step)),
    }
  }
}

interface SavedCreatedGoal {
  goalId: string
  title: string
  deadline: string
}

export function createUseGoalCreateRun<
  TInput,
  THints extends {
    hint: GoalStepHint | null
    submit: (step: GoalFlowStep) => void
    clear: () => void
    show: (error: GoalFlowStepError) => void
  },
>({
  useRef,
  useGuidedGoalFlow,
  useGoalCreation,
  useStepHints,
  captureGuidedFlowCompleted,
}: {
  useRef: <Value>(initial: Value) => { current: Value }
  useGuidedGoalFlow: (options: GoalFlowOptions) => GuidedGoalFlowNavigation
  useGoalCreation: (options: {
    open: boolean
    fromHabit?: CreateGoalSheetProps['fromHabit']
    initialHabitIds?: string[]
    translate: (key: string, values?: Record<string, string | number | Date>) => string
    locale: string
    showError: (message: string) => void
    closeSheet: (finish: () => void) => void
    onCreated: (goalId: string, habitIds: string[]) => void
    onClose: () => void
  }) => GoalCreationState<TInput>
  useStepHints: (draft: Pick<GoalDraftPort, 'description' | 'targetValue' | 'unit'>, flow: GuidedGoalFlowNavigation) => THints
  captureGuidedFlowCompleted: (flowName: 'goal_create', stepCount: number, usedAi: boolean) => void
}) {
  return function useGoalCreateRun({
    props,
    onSaved,
    t,
    locale,
    showError,
  }: {
    props: CreateGoalSheetProps
    onSaved: (goal: SavedCreatedGoal) => void
    t: (key: string, values?: Record<string, string | number | Date>) => string
    locale: string
    showError: (message: string) => void
  }) {
    const submitted = useRef<Omit<SavedCreatedGoal, 'goalId'>>({ title: '', deadline: '' })
    const saved = useRef<SavedCreatedGoal | null>(null)
    const fromHabit = Boolean(props.fromHabit) || (props.initialHabitIds?.length ?? 0) > 0
    const flow = useGuidedGoalFlow({ mode: 'create', fromHabit })
    const form = useGoalCreation({
      open: true,
      fromHabit: props.fromHabit,
      initialHabitIds: props.initialHabitIds,
      translate: t,
      locale,
      showError,
      closeSheet: (finish) => finish(),
      onCreated: (goalId, habitIds) => {
        saved.current = { goalId, ...submitted.current }
        captureGuidedFlowCompleted('goal_create', flow.steps.length, false)
        props.onCreated?.(goalId, habitIds)
      },
      onClose: () => {
        if (saved.current) onSaved(saved.current)
        else props.onClose()
      },
    })
    const hints = useStepHints(form, flow)
    const draft: GoalDraftPort = {
      goalType: form.goalType,
      description: form.description,
      targetValue: form.targetValue,
      unit: form.unit,
      deadline: form.deadline,
      setDescription: (value) => { hints.clear(); form.setDescription(value) },
      setTargetValue: (value) => { hints.clear(); form.setTargetValue(value) },
      setUnit: (value) => { hints.clear(); form.setUnit(value) },
      setDeadline: form.setDeadline,
      chooseType: (type: GoalType) => { if (type !== form.goalType) form.handleTypeChange(type) },
    }
    const create = () => {
      const error = getGoalFlowStepError('what', form, locale) ?? getGoalFlowStepError('amount', form, locale)
      if (error) {
        hints.show(error)
        flow.open(goalFlowStepOfField(error.field))
        return
      }
      submitted.current = { title: buildGoalTitle(form.description, form.targetValue, form.unit), deadline: form.deadline }
      void form.onSubmit()
    }
    const requestClose = () => {
      if (!form.isSubmitting) form.dismissGuard.requestDismiss()
    }
    return {
      fromHabit,
      flow,
      form,
      hints,
      draft,
      create,
      requestClose,
      saveError: form.formError || Object.values(form.fieldErrors)[0],
    }
  }
}
