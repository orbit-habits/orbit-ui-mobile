import { describe, expect, it } from 'vitest'
import { STREAK_FROZEN_SCENE } from '../utils/streak-scenes'

describe('the streak scenes', () => {
  it('rests Orbit in the ice of a protected day, in the room above the words of the freeze sheet', () => {
    expect(STREAK_FROZEN_SCENE).toEqual({ act: 'frost', options: { target: 'room', block: 1.2, size: 0.7 } })
  })
})
