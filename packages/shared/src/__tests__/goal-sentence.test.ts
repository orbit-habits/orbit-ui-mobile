import { describe, expect, it } from 'vitest'
import { buildGoalSentence, goalAmountFromStepper, goalAmountShown, goalClimb, parseGoalAmount, type GoalSentenceInput } from '../utils'

const words: Record<string, string> = { 'goalSentence.my': 'My goal is', 'goalSentence.measures': 'It measures', 'goalSentence.progress': 'the progress', 'goalSentence.target': 'The target is', 'goalSentence.by': 'by', 'goalSentence.has': 'It has', 'goalSentence.none': 'no deadline', 'goalSentence.habits': 'Habits:', 'goalSentence.noHabits': 'none yet', 'goals.form.targetValueQuestion': 'How much?', 'goals.form.typeQuestion': 'How to count?' }
const translate = (key: string) => words[key] ?? key
const base: GoalSentenceInput = { mode: 'create', step: 'what', trail: [], goalType: 'Standard', description: 'read', targetValue: '12', unit: 'books', deadline: '', locale: 'en', translate }

describe('the sentence of a goal', () => {
  it('holds only what the person said, and asks the next question', () => {
    expect(buildGoalSentence(base).map((piece) => piece.kind === 'word' ? `[${piece.text}]` : piece.text)).toEqual(['My goal is', '[read]'])
    const pieces = buildGoalSentence({ ...base, step: 'amount' })
    expect(pieces.at(-1)).toEqual({ kind: 'question', text: 'How much?' })
    expect(pieces.flatMap((piece) => (piece.kind === 'word' ? [piece.id] : []))).toEqual(['what', 'amount'])
  })

  it('keeps to what the person said when a word opens an earlier step', () => {
    const ids = (trail: GoalSentenceInput['trail']) => buildGoalSentence({ ...base, trail }).flatMap((piece) => (piece.kind === 'word' ? [piece.id] : []))
    expect(ids(['amount'])).toEqual(['what', 'amount'])
    expect(ids(['summary'])).toEqual(['what', 'amount', 'deadline', 'track'])
  })

  it('shows 0 for a target that nobody filled in, never an empty word', () => {
    const amount = (targetValue: string, unit: string) => buildGoalSentence({ ...base, step: 'amount', targetValue, unit }).flatMap((piece) => (piece.kind === 'word' && piece.id === 'amount' ? [piece.text] : []))
    expect(amount('', '')).toEqual(['0'])
    expect(amount(' ', 'books')).toEqual(['0 books'])
    expect(amount('12500', 'steps')).toEqual(['12,500 steps'])
  })

  it('writes a typed decimal in the way of the language', () => {
    const amount = (targetValue: string, locale: string) => buildGoalSentence({ ...base, step: 'amount', targetValue, unit: 'km', locale }).flatMap((piece) => (piece.kind === 'word' && piece.id === 'amount' ? [piece.text] : []))
    expect(amount('1.5', 'pt-BR')).toEqual(['1,5 km'])
  })

  it('writes a typed decimal in the way of the language', () => {
    const amount = (targetValue: string, locale: string) => buildGoalSentence({ ...base, step: 'amount', targetValue, unit: 'km', locale }).flatMap((piece) => (piece.kind === 'word' && piece.id === 'amount' ? [piece.text] : []))
    expect(amount('1.5', 'pt-BR')).toEqual(['1,5 km'])
  })

  it('says the target and the deadline before how it counts, as the drawing does', () => {
    const pieces = buildGoalSentence({ ...base, step: 'summary', habitNames: ['Read'] })
    expect(pieces.flatMap((piece) => (piece.kind === 'word' ? [piece.id] : []))).toEqual(['what', 'amount', 'deadline', 'track', 'habits'])
  })

  it('shows every word on the summary, with the habits word only when the habits are named', () => {
    const summary = buildGoalSentence({ ...base, step: 'summary', habitNames: ['Read'] })
    expect(summary.filter((piece) => piece.kind === 'word')).toHaveLength(5)
    expect(summary.some((piece) => piece.kind === 'question')).toBe(false)
    expect(buildGoalSentence({ ...base, step: 'summary' }).filter((piece) => piece.kind === 'word')).toHaveLength(4)
  })

  it('says the year of a deadline that is not in this year', () => {
    const deadline = (value: string) => buildGoalSentence({ ...base, step: 'summary', deadline: value }).flatMap((piece) => (piece.kind === 'word' && piece.id === 'deadline' ? [piece.text] : []))
    const year = new Date().getFullYear()
    expect(deadline(`${year}-12-31`)).toEqual(['December 31'])
    expect(deadline(`${year + 1}-12-31`)).toEqual([`December 31, ${year + 1}`])
  })

  it('locks the track word in edit and the habits word that cannot change', () => {
    const edit = buildGoalSentence({ ...base, mode: 'edit', step: 'summary', habitNames: [], habitsEditable: false })
    expect(edit.flatMap((piece) => (piece.kind === 'word' && piece.disabled ? [piece.id] : []))).toEqual(['track', 'habits'])
  })
})

describe('the amount of a goal', () => {
  it('reads a typed decimal number with a point or a comma', () => {
    expect(parseGoalAmount('2.5', 'en')).toBe(2.5)
    expect(parseGoalAmount('2,5', 'en')).toBe(2.5)
    expect(parseGoalAmount('0', 'en')).toBeNull()
    expect(parseGoalAmount('abc', 'en')).toBeNull()
    expect(goalAmountShown('', 'en')).toBe(0)
  })

  it('steps without floating point noise', () => {
    expect(goalAmountFromStepper(0.1 + 1)).toBe('1.1')
    expect(goalAmountFromStepper(-1)).toBe('0')
    expect(goalAmountFromStepper(43.5, 'pt-BR')).toBe('43,5')
  })
})

describe('the staircase of a goal', () => {
  it('has a step for each part of the target, to 12, and counts the done ones', () => {
    expect(goalClimb({ targetValue: 12, progressPercentage: 75 })).toEqual({ count: 12, on: 9 })
    expect(goalClimb({ targetValue: 13, progressPercentage: 50 })).toEqual({ count: 12, on: 6 })
    expect(goalClimb({ targetValue: 500, progressPercentage: 150 })).toEqual({ count: 12, on: 12 })
    expect(goalClimb({ targetValue: 0.2, progressPercentage: 0 })).toEqual({ count: 1, on: 0 })
  })
})
