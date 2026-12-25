import { describe, expect, it, vi } from 'vitest'
import { createUseGoalProgressStep } from '../hooks/goal-progress-step-core'
import { createHookStateHarness } from '../test-support/hook-state'

type Save = (request: { currentValue: number }) => Promise<unknown>

function openStepper(goal: { currentValue: number; targetValue: number }, save: Save, refetch: () => Promise<unknown>) {
  const harness = createHookStateHarness()
  const wanted = { current: goal.currentValue }
  const running = { current: false }
  const refs: unknown[] = [wanted, running]
  let place = 0
  const useStep = createUseGoalProgressStep({ useRef: <T,>() => refs[place++ % refs.length] as { current: T }, useState: harness.useState })
  return () => harness.render(() => useStep(goal, save, refetch))
}

describe('the one-tap progress of a goal', () => {
  it('saves a tap that arrives while the goal is read again', async () => {
    const goal = { currentValue: 3, targetValue: 10 }
    const save = vi.fn<Save>(async ({ currentValue }) => { goal.currentValue = currentValue })
    let finishRead: () => void = () => undefined
    const refetch = vi.fn(() => new Promise<void>((resolve) => { finishRead = resolve }))
    const render = openStepper(goal, save, refetch)
    const saving = render().step(4)
    await vi.waitFor(() => expect(refetch).toHaveBeenCalledTimes(1))
    void render().step(5)
    finishRead()
    await vi.waitFor(() => expect(refetch).toHaveBeenCalledTimes(2))
    finishRead()
    await saving
    expect(save.mock.calls.map(([request]) => request.currentValue)).toEqual([4, 5])
    expect(render().value).toBe(5)
  })

  it.each([
    { from: 2.3, target: 5, next: 2.3 - 1, saved: 1.3 },
    { from: 12, target: 10, next: 11, saved: 11 },
    { from: 9.5, target: 10, next: 10.5, saved: 10 },
    { from: 0.5, target: 10, next: -0.5, saved: 0 },
  ])('goes from $from to $saved with a target of $target', async ({ from, target, next, saved }) => {
    const save = vi.fn<Save>(async () => undefined)
    await openStepper({ currentValue: from, targetValue: target }, save, async () => undefined)().step(next)
    expect(save.mock.calls).toEqual([[{ currentValue: saved }]])
  })
})
