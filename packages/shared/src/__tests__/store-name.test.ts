import { describe, expect, it } from 'vitest'
import { getStoreName } from '../utils/store-name'

describe('getStoreName', () => {
  it.each([
    ['ios', 'appStore'],
    ['android', 'googlePlay'],
    ['web', 'web'],
    ['windows', 'web'],
  ])('names the %s store as %s', (platform, store) => {
    expect(getStoreName(platform)).toBe(store)
  })
})
