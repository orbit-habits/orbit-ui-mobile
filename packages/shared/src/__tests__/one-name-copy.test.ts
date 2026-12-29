import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

type Messages = Record<string, unknown>

const LEGAL = ['terms', 'privacy']

function flatten(messages: Messages, prefix = ''): Array<[string, string]> {
  return Object.entries(messages).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${prefix}${key}`, value] as [string, string]]
      : flatten(value as Messages, `${prefix}${key}.`),
  )
}

const forPeople = (messages: Messages) => flatten(messages).filter(([key]) => !LEGAL.includes(key.split('.')[0]!))
const catalogs = [['en', en as Messages], ['pt-BR', ptBR as Messages]] as const

// WHY: Nielsen Norman Group, Error-Message Guidelines: avoid technical jargon. https://www.nngroup.com/articles/error-message-guidelines/
const FALSE_OR_BUILDER_WORDS = [
  /data final/i,
  /data de fim/i,
  /tente novamente/i,
  /senha/i,
  /password/i,
  /AAAA-MM-DD/,
  /YYYY-MM-DD/,
  /o servidor já pede/i,
]

describe('one thing has one name, and no text says something false', () => {
  it.each(catalogs)('the texts for people in %s hold no false sentence and no word of the builders', (_language, messages) => {
    const hits = forPeople(messages).flatMap(([key, value]) => FALSE_OR_BUILDER_WORDS.filter((word) => word.test(value)).map((word) => `${key}: ${word}`))
    expect(hits).toEqual([])
  })

  it.each(catalogs)('the record of the month in %s has another name than the record of all time', (_language, messages) => {
    const copy = messages as typeof en
    expect(copy.calendar.bestStreak).not.toBe(copy.progressScreen.streak.longest)
  })

  it('names the tier of the streak with a word that the level of the points does not use', () => {
    expect(ptBR.progressScreen.streak.tier).not.toMatch(/nível/i)
    expect(ptBR.streakDisplay.detail.tierTileLabel).not.toMatch(/nível/i)
  })
})
