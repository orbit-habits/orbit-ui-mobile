import { describe, expect, it } from 'vitest'
import { habitFormSchema } from '../validation/habit-form'

describe('habitFormSchema frequencyQuantity int().min(1) boundary', () => {
  it('rejects a fractional value with an int type issue', () => {
    const result = habitFormSchema.safeParse({ title: 'Run', frequencyQuantity: 1.5 })
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues).toHaveLength(1)
    const [issue] = result.error.issues
    expect(issue?.path).toEqual(['frequencyQuantity'])
    expect(issue?.code).toBe('invalid_type')
    expect(issue?.message).toBe('Invalid input: expected int, received number')
  })

  it('rejects zero exactly at the min(1) boundary with a too_small issue', () => {
    const result = habitFormSchema.safeParse({ title: 'Run', frequencyQuantity: 0 })
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues).toHaveLength(1)
    const [issue] = result.error.issues
    expect(issue?.path).toEqual(['frequencyQuantity'])
    expect(issue?.code).toBe('too_small')
    expect(issue?.message).toBe('Too small: expected number to be >=1')
  })

  it('rejects a negative integer below the min(1) boundary', () => {
    const result = habitFormSchema.safeParse({ title: 'Run', frequencyQuantity: -3 })
    expect(result.success).toBe(false)
    if (result.success) return
    const [issue] = result.error.issues
    expect(issue?.path).toEqual(['frequencyQuantity'])
    expect(issue?.code).toBe('too_small')
  })

  it('accepts the smallest valid integer exactly at the min(1) boundary', () => {
    const result = habitFormSchema.safeParse({ title: 'Run', frequencyQuantity: 1 })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.frequencyQuantity).toBe(1)
  })

  it('accepts a larger valid integer', () => {
    const result = habitFormSchema.safeParse({ title: 'Run', frequencyQuantity: 7 })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.frequencyQuantity).toBe(7)
  })

  it('accepts a null frequencyQuantity without applying the int/min constraints', () => {
    const result = habitFormSchema.safeParse({ title: 'Run', frequencyQuantity: null })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.frequencyQuantity).toBeNull()
  })

  it('treats an omitted frequencyQuantity as undefined', () => {
    const result = habitFormSchema.safeParse({ title: 'Run' })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.frequencyQuantity).toBeUndefined()
  })
})

describe('habitFormSchema intervalWeeks 1 through 52 boundary', () => {
  it('rejects zero', () => {
    const intervalWeeks = 0
    const result = habitFormSchema.safeParse({ title: 'Run', intervalWeeks })
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues[0]?.path).toEqual(['intervalWeeks'])
  })

  it.each([1, 52])('accepts in-range integer %i', (intervalWeeks) => {
    const result = habitFormSchema.safeParse({ title: 'Run', intervalWeeks })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.intervalWeeks).toBe(intervalWeeks)
  })

  it('rejects an interval above the API maximum', () => {
    const result = habitFormSchema.safeParse({ title: 'Run', intervalWeeks: 53 })
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues[0]?.path).toEqual(['intervalWeeks'])
    expect(result.error.issues[0]?.code).toBe('too_big')
  })

  it('rejects a fractional interval', () => {
    const result = habitFormSchema.safeParse({ title: 'Run', intervalWeeks: 1.5 })
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues[0]?.path).toEqual(['intervalWeeks'])
  })

  it('keeps an omitted interval optional', () => {
    const result = habitFormSchema.safeParse({ title: 'Run' })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.intervalWeeks).toBeUndefined()
  })
})
