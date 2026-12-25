import { describe, expect, it } from 'vitest'
import { sceneObjectOfPhrase } from '../utils/scene-object'

describe('the drawing of a habit with no emoji', () => {
  it.each([
    ['Tomar água', 'glass'], ['Água', 'glass'], ['Tomar agua', 'glass'], ['Tomar remédio', 'bottle'], ['Drink water', 'glass'], ['Ligar para a mãe', undefined],
  ])('reads "%s" as %s', (phrase, object) => {
    expect(sceneObjectOfPhrase(phrase)).toBe(object)
  })
})
