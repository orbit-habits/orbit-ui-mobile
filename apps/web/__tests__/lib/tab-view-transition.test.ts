import { describe, expect, it } from 'vitest'
import { isDirectNavigation } from '@/lib/motion/route-intent'

describe('direct navigation', () => {
  it.each([
    ['/', '/calendar'],
    ['/calendar', '/profile'],
    ['/profile', '/progress'],
    ['/progress', '/'],
  ])('shows %s to %s at once in either direction', (from, to) => {
    expect(isDirectNavigation(from, to, 'tab')).toBe(true)
    expect(isDirectNavigation(to, from, 'back')).toBe(true)
    expect(isDirectNavigation(from, to, 'neutral')).toBe(true)
  })

  it('distinguishes a tab press on a detail page from its back button', () => {
    expect(isDirectNavigation('/progress/goals', '/progress', 'tab')).toBe(true)
    expect(isDirectNavigation('/progress/goals', '/progress', 'back')).toBe(false)
  })

  it('keeps keyboard and palette navigation instant', () => {
    expect(isDirectNavigation('/', '/progress', 'instant')).toBe(true)
    expect(isDirectNavigation('/calendar', '/habits/h1', 'instant')).toBe(true)
  })

  it('keeps the page entrance for a push, even after a tab press', () => {
    expect(isDirectNavigation('/', '/habits/h1', 'forward')).toBe(false)
    expect(isDirectNavigation('/', '/habits/h1', 'tab')).toBe(false)
    expect(isDirectNavigation('/', '/', 'neutral')).toBe(false)
  })
})
