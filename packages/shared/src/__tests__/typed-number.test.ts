import { describe, expect, it } from 'vitest'
import { readTypedNumber } from '../utils/goal-amount'
import { buildGoalSentence } from '../utils/goal-sentence'

const PORTUGUESE = [
  ['10.000', 10_000], ['1.500', 1500], ['1.500,50', 1500.5], ['1.234.567', 1_234_567], ['1,5', 1.5], ['1.5', 1.5],
  ['0,500', 0.5], ['0.500', 0.5], ['21', 21], ['10 000', 10_000], ['1.50.0', null], ['abc', null], ['', null],
] as const
const ENGLISH = [
  ['10,000', 10_000], ['1,500.50', 1500.5], ['1.5', 1.5], ['1,5', 1.5], ['0.500', 0.5], ['1.500', 1.5], ['1.50.0', null], ['abc', null], ['', null],
] as const

describe('a typed number', () => {
  it.each(PORTUGUESE)('reads "%s" in Portuguese as %s', (typed, value) => {
    expect(readTypedNumber(typed, 'pt-BR')).toBe(value)
  })

  it.each(ENGLISH)('reads "%s" in English as %s', (typed, value) => {
    expect(readTypedNumber(typed, 'en')).toBe(value)
  })

  it('reads a text that a person is still typing as the number so far', () => {
    expect(readTypedNumber('10.', 'pt-BR')).toBe(10)
    expect(readTypedNumber('10,', 'pt-BR')).toBe(10)
    expect(readTypedNumber('-5', 'en')).toBe(-5)
  })

  it.each([['pt-BR', '10.000', 'A meta a atingir é 10.000 passos'], ['en', '10,000', 'The target is 10,000 steps']] as const)('the sentence of a %s goal shows the value that Orbit saves', (locale, typed, shown) => {
    const words: Record<string, string> = { 'goalSentence.my': locale === 'en' ? 'My goal is' : 'Minha meta é', 'goalSentence.target': locale === 'en' ? '. The target is' : '. A meta a atingir é' }
    const pieces = buildGoalSentence({ mode: 'create', step: 'amount', trail: ['what'], goalType: 'Standard', description: 'Walk', targetValue: typed, unit: locale === 'en' ? 'steps' : 'passos', deadline: '', locale, translate: (key) => words[key] ?? key })
    const text = pieces.filter((piece) => piece.kind !== 'question').map((piece) => piece.text).join(' ')
    expect(text).toContain(shown)
  })
})
