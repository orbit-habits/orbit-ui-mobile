import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

type Words = Record<string, unknown>

function read(words: Words, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Words | undefined)?.[part], words)
}

const BASE_COPY: ReadonlyArray<{ key: string; guidedKey: string; en: string; ptBR: string }> = [
  { key: 'todayAstra.offline', guidedKey: 'todayAstra.guided.offline', en: 'Orbit needs the internet, but you can still log your habits.', ptBR: 'O Orbit precisa de internet, mas você ainda pode marcar os seus hábitos.' },
  { key: 'habits.detail.loadError', guidedKey: 'habits.detail.orbit.loadError', en: 'We could not load this habit.', ptBR: 'Não foi possível carregar este hábito.' },
]

describe('the words of Orbit stay apart from the plain words', () => {
  it.each(BASE_COPY)('keeps the plain text of $key apart from the words of Orbit in $guidedKey', (row) => {
    expect(read(en, row.key)).toBe(row.en)
    expect(read(ptBR, row.key)).toBe(row.ptBR)
    expect(typeof read(en, row.guidedKey)).toBe('string')
    expect(typeof read(ptBR, row.guidedKey)).toBe('string')
    expect([read(en, row.guidedKey), read(ptBR, row.guidedKey)]).not.toEqual([row.en, row.ptBR])
  })
})
