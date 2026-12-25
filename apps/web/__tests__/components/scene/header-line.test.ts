import { describe, expect, it } from 'vitest'
import { headerLine } from '@/components/scene/scene-runtime'

describe('the line that Orbit passes under when its page scrolls', () => {
  it('cuts nothing on a page at rest, so Orbit can stand above its seat', () => {
    expect(headerLine(48, 0)).toBeNull()
  })

  it('comes down with the scroll and stops under the header', () => {
    expect(headerLine(48, 12)).toBe(12)
    expect(headerLine(48, 48)).toBe(48)
    expect(headerLine(48, 900)).toBe(48)
  })
})
