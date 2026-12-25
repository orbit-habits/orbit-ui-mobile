import type { Goal, UpdateGoalProgressRequest } from '../types/goal'
import { goalAmountFromStepper } from '../utils/goal-amount'

type StepGoal = Pick<Goal, 'currentValue' | 'targetValue'>

interface GoalProgressStepDependencies {
  useRef: <T>(value: T) => { current: T }
  useState: <T>(value: T) => [T, (next: T) => void]
}

/** The one-tap change of the progress of a goal. The number changes at once, one request runs at a time, and the last number wins. */
export function createUseGoalProgressStep({ useRef, useState }: GoalProgressStepDependencies) {
  return function useGoalProgressStep(goal: StepGoal, save: (request: UpdateGoalProgressRequest) => Promise<unknown>, refetchDetail: () => Promise<unknown>) {
    const wanted = useRef(goal.currentValue)
    const running = useRef(false)
    const [shown, setShown] = useState<number | null>(null)
    const [failure, setFailure] = useState<unknown>(null)

    async function step(next: number) {
      const value = Number(goalAmountFromStepper(Math.min(Math.max(goal.targetValue, goal.currentValue), next)))
      wanted.current = value
      setShown(value)
      if (running.current) return
      running.current = true
      setFailure(null)
      try {
        let sent: number
        do {
          sent = wanted.current
          await save({ currentValue: sent })
          if (wanted.current === sent) await refetchDetail()
        } while (wanted.current !== sent)
      } catch (error: unknown) {
        setFailure(error)
      }
      running.current = false
      setShown(null)
    }

    return { value: shown ?? goal.currentValue, failure, step }
  }
}
