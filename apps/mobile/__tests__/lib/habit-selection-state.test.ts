import { describe, expect, it } from 'vitest'
import { shouldResetSelectionForViewChange } from '@/lib/habit-selection-state'

describe('habit selection state helpers', () => {
  it('does not reset selection when the active view is unchanged', () => {
    expect(shouldResetSelectionForViewChange('today', 'today')).toBe(false)
  })

  it('resets selection when the active view changes', () => {
    expect(shouldResetSelectionForViewChange('today', 'all')).toBe(true)
  })
})
