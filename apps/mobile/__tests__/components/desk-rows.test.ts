import { describe, expect, it } from 'vitest'
import { firstCutTop } from '@/components/kit/desk-rows'

const pill = (top: number) => ({ top, height: 44 })
const twoRows = [pill(104), pill(104), pill(104), pill(156)]

describe('firstCutTop', () => {
  it('ends the scroll above the row that the bottom edge cuts', () => {
    expect(firstCutTop(twoRows, 169)).toBe(156)
  })

  it('keeps the scroll when every pill fits', () => {
    expect(firstCutTop(twoRows, 200)).toBeNull()
  })

  it('keeps the scroll when the edge falls between two rows', () => {
    expect(firstCutTop(twoRows, 152)).toBeNull()
  })

  it('takes the highest cut pill when rows of pills differ in height', () => {
    expect(firstCutTop([pill(104), { top: 100, height: 60 }], 140)).toBe(100)
  })

  it('ignores a pill that only touches the edge within half a point', () => {
    expect(firstCutTop([pill(104)], 148.3)).toBeNull()
  })

  it('has no cut with no pills', () => {
    expect(firstCutTop([], 120)).toBeNull()
  })
})
