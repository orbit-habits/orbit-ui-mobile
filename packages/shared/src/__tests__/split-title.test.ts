import { describe, expect, it } from 'vitest'
import { splitTitle } from '../utils/split-title'

describe('splitTitle', () => {
  it.each([
    ['Você concluiu quatro metas', 'Você concluiu|quatro metas'],
    ['Three short words', 'Three|short words'],
    ['One two three four five', 'One two three|four five'],
    ['Two words', 'Two words'],
    ['  Alone  ', 'Alone'],
    ['Keep my|own break here', 'Keep my|own break here'],
  ])('breaks %j into %j', (text, expected) => {
    expect(splitTitle(text)).toBe(expected)
  })
})
