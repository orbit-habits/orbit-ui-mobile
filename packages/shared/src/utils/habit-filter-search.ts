import type { NormalizedHabit } from '../types/habit'
import type { NormalizedHabitQueryData } from './habit-normalization'

type SearchMatch = NonNullable<NormalizedHabit['searchMatches']>[number]

function words(text: string): string[] {
  return text.split(' ').filter(Boolean)
}

function withinDistance(text: string, term: string, limit: number, previousRow: number[], currentRow: number[]): boolean {
  let previous = previousRow
  let current = currentRow
  for (let column = 0; column <= term.length; column++) previous[column] = column
  for (let row = 1; row <= text.length; row++) {
    current[0] = row
    const start = Math.max(1, row - limit)
    const end = Math.min(term.length, row + limit)
    if (start > 1) current[start - 1] = limit + 1
    if (end < term.length) current[end + 1] = limit + 1
    for (let column = start; column <= end; column++) {
      const cost = text[row - 1] === term[column - 1] ? 0 : 1
      current[column] = Math.min(current[column - 1]! + 1, previous[column]! + 1, previous[column - 1]! + cost)
    }
    const held = previous
    previous = current
    current = held
  }
  return previous[term.length]! <= limit
}

// https://github.com/orbit-habits/orbit-api/blob/main/src/Orbit.Application/Habits/Services/FuzzyMatcher.cs
export function createHabitTextMatcher(term: string): (text: string) => boolean {
  if (!term.trim()) return () => false
  const exactTerm = ordinalUpper(term)
  const searchWords = words(term).map((word) => ({
    value: invariantLower(word),
    distance: word.length >= 8 ? 2 : 1,
  }))
  const previous: number[] = []
  const current: number[] = []
  return (text) => {
    if (!text.trim()) return false
    if (ordinalUpper(text).includes(exactTerm)) return true
    if (term.length <= 2) return false
    const candidates = words(text).map(invariantLower)
    return searchWords.every(({ value, distance }) => candidates.some((candidate) =>
      Math.abs(candidate.length - value.length) <= distance &&
      (candidate === value || withinDistance(candidate, value, distance, previous, current))))
  }
}

function ordinalUpper(value: string): string {
  const uppercase = value.toUpperCase()
  if (uppercase.length === value.length && !value.includes('ſ')) return uppercase
  return value.replace(/./gu, (character) => {
    const upper = character.toUpperCase()
    return upper.length === character.length && character !== 'ſ' ? upper : character
  })
}

function invariantLower(value: string): string {
  if (!/[İΣ]/u.test(value)) return value.toLowerCase()
  return value.replace(/[A-Z\u0080-\uFFFF]/g, (character) => {
    const lower = character.toLowerCase()
    return lower.length === 1 ? lower : character
  })
}

function matchHabitFields(habit: NormalizedHabit, matchesText: (text: string) => boolean): SearchMatch[] {
  const matches: SearchMatch[] = []
  if (matchesText(habit.title)) matches.push({ field: 'title', value: null })
  if (habit.description && matchesText(habit.description)) matches.push({ field: 'description', value: null })
  for (const tag of habit.tags) if (matchesText(tag.name)) matches.push({ field: 'tag', value: tag.name })
  return matches
}

export function annotateHabitFilterMatches(
  data: NormalizedHabitQueryData | undefined,
  query: string,
  date: string | undefined,
): NormalizedHabitQueryData | undefined {
  const term = query.trim()
  if (!data || !term) return data
  const matchesText = createHabitTextMatcher(term)
  const habitsById = new Map(data.habitsById)
  const visit = (habit: NormalizedHabit): SearchMatch[] => {
    const relevant = !habit.parentId || (!habit.isCompleted &&
      (date === undefined || habit.isGeneral || habit.scheduledDates.includes(date) || habit.isOverdue))
    const own = relevant ? matchHabitFields(habit, matchesText) : []
    const descendants: SearchMatch[] = []
    for (const id of data.childrenByParent.get(habit.id) ?? []) {
      const child = data.habitsById.get(id)
      if (child) descendants.push(...visit(child))
    }
    if (own.length || descendants.length || habit.searchMatches?.length) {
      habitsById.set(habit.id, { ...habit, searchMatches: own.length || descendants.length ? [...own, ...descendants] : null })
    }
    if (habit.isCompleted) return []
    if (own.length && habit.parentId) descendants.unshift({ field: 'child', value: habit.title })
    return descendants
  }
  for (const habit of data.topLevelHabits) visit(habit)
  return { ...data, habitsById, topLevelHabits: data.topLevelHabits.map((habit) => habitsById.get(habit.id)!) }
}
