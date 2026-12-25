import { describe, expect, it } from 'vitest'
import { deskScene } from '../utils/desk-scene'
import type { SceneSpec } from '../contracts/kit'

const thing = (n: number): SceneSpec => ({ act: 'thing', options: { target: 'thing', n } })

describe('deskScene', () => {
  it('keeps the parts on the answers and drops Orbit in the sky', () => {
    expect(deskScene({ act: 'system', options: { target: 'sky', with: [thing(0), thing(1)] }, flip: true }))
      .toEqual({ act: 'thing', options: { target: 'thing', n: 0, with: [thing(1)] }, flip: true })
  })

  it('is empty for a scene that has Orbit alone, and for no scene', () => {
    expect(deskScene({ act: 'hello', options: { target: 'sky' } })).toBeUndefined()
    expect(deskScene(undefined)).toBeUndefined()
  })
})
