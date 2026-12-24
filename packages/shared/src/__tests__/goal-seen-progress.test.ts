import { describe, expect, it } from 'vitest'
import { goalProgressSweepStart, parseGoalSeenProgress, recordGoalSeenProgress } from '../utils/goal-seen-progress'

describe('the progress of a goal since the last visit', () => {
  it('stores what the list shows and reads it back', () => {
    const seen = recordGoalSeenProgress([{ id: 'a', progressPercentage: 40 }, { id: 'b', progressPercentage: 0 }])
    expect(parseGoalSeenProgress(JSON.stringify(seen))).toEqual({ a: 40, b: 0 })
  })

  it.each([null, undefined, '', 'not json', '[1,2]', '3', 'null'])('reads the damaged value %j as nothing seen', (raw) => {
    expect(parseGoalSeenProgress(raw)).toEqual({})
  })

  it('drops an entry that is not a number', () => {
    expect(parseGoalSeenProgress('{"a":40,"b":"60","c":null}')).toEqual({ a: 40 })
  })

  it('sweeps the ring only when a seen value changed', () => {
    expect(goalProgressSweepStart({ a: 40 }, 'a', 60)).toBe(40)
    expect(goalProgressSweepStart({ a: 0 }, 'a', 60)).toBe(0)
    expect(goalProgressSweepStart({ a: 60 }, 'a', 60)).toBeNull()
    expect(goalProgressSweepStart({}, 'a', 60)).toBeNull()
    expect(goalProgressSweepStart(null, 'a', 60)).toBeNull()
  })
})
