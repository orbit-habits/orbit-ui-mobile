import { describe, expect, it } from 'vitest'
import { createUseGoalProgressStep } from '../hooks/goal-progress-step-core'

function mount(save: (request: { currentValue: number }) => Promise<unknown>, refetch: () => Promise<unknown>) {
  const cells: unknown[] = []
  let at = 0
  const useCell = <T,>(value: T) => {
    const place = at++
    if (!(place in cells)) cells[place] = value
    return place
  }
  const useGoalProgressStep = createUseGoalProgressStep({
    useRef: <T,>(value: T) => { const place = useCell({ current: value }); return cells[place] as { current: T } },
    useState: <T,>(value: T) => { const place = useCell(value); return [cells[place] as T, (next: T) => { cells[place] = next }] },
  })
  return () => { at = 0; return useGoalProgressStep({ currentValue: 3, targetValue: 10 }, save, refetch) }
}

describe('the one tap change of a goal', () => {
  it('saves a tap that comes while the goal reads again', async () => {
    const sent: number[] = []
    let reads = 0
    let readAgain: () => void = () => undefined
    const read = mount(
      (request) => { sent.push(request.currentValue); return Promise.resolve() },
      () => { reads += 1; return reads === 1 ? new Promise<void>((resolve) => { readAgain = resolve }) : Promise.resolve() },
    )
    const first = read().step(4)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(reads).toBe(1)
    void read().step(5)
    expect(read().value).toBe(5)
    readAgain()
    await first
    expect(sent).toEqual([4, 5])
    expect(reads).toBe(2)
  })
})
