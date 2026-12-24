import { expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

const QUESTION_KEYS = [
  'auth.email',
  'auth.verificationCode',
  'stepUp.codeLabel',
  'profile.editName.label',
  'profile.language.question',
  'profile.timezonePicker.question',
  'profile.connections.notionQuestion',
  'onboarding.featureGuide.question',
  'settings.weekStartDay.question',
  'settings.clock.question',
  'orbitMcp.keyName',
  'profile.apiKeys.scopeLabel',
  'profile.support.subject',
  'profile.support.message',
  'chat.choice.freeText',
  'chat.recordList.filter',
  'chat.templates.searchQuestion',
  'chat.habitSuggestions.promptQuestion',
  'onboarding.flow.what.label',
  'onboarding.flow.when.direct',
  'onboarding.flow.when.scheduleMode',
  'onboarding.flow.when.frequencyUnitLabel',
  'onboarding.flow.when.daysLabel',
  'onboarding.flow.when.timeLabel',
  'shareCard.periodQuestion',
  'habits.search.question',
  'habits.moveParent.searchQuestion',
  'habits.moveParent.destinations',
] as const

const SCREEN_QUESTIONS = {
  signInEmail: ['auth.email'],
  signInCode: ['auth.verificationCode'],
  apiKeySheet: ['orbitMcp.keyName', 'profile.apiKeys.scopeLabel'],
  support: ['profile.support.subject', 'profile.support.message'],
  onboardingWhat: ['onboarding.flow.what.title', 'onboarding.flow.what.label'],
  onboardingWhen: ['onboarding.flow.when.direct', 'onboarding.flow.when.scheduleMode', 'onboarding.flow.when.frequencyUnitLabel', 'onboarding.flow.when.daysLabel', 'onboarding.flow.when.timeLabel'],
  moveParent: ['habits.moveParent.searchQuestion', 'habits.moveParent.destinations'],
  choiceBlock: ['chat.choice.freeText'],
} as const

const RETIRED_KEYS = ['profile.language.description', 'settings.weekStartDay.title', 'profile.freshStart.confirmLabel', 'orbitMcp.expiresAtLabel', 'profile.apiKeys.setExpiry'] as const

function lookup(messages: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], messages)
}

it.each(QUESTION_KEYS.flatMap((key) => [{ key, locale: 'en', messages: en }, { key, locale: 'pt-BR', messages: ptBR }]))('asks $key as a question in $locale', ({ key, messages }) => {
  const label = lookup(messages, key)
  expect(typeof label).toBe('string')
  expect(label as string).toMatch(/\?/)
})

it.each(RETIRED_KEYS)('retires the system label %s that the question replaced', (key) => {
  expect(lookup(en, key)).toBeUndefined()
  expect(lookup(ptBR, key)).toBeUndefined()
})

it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('says the word ORBIT that a fresh start needs, as an instruction, in $locale', ({ messages }) => {
  const hint = lookup(messages, 'profile.freshStart.confirmInstruction') as string
  expect(hint).toContain('ORBIT')
  expect(hint).not.toMatch(/\?/)
})

it.each(Object.entries(SCREEN_QUESTIONS).flatMap(([screen, keys]) => [{ screen, keys, locale: 'en', messages: en }, { screen, keys, locale: 'pt-BR', messages: ptBR }]))('never asks the same question twice on $screen in $locale', ({ keys, messages }) => {
  const questions = keys.map((key) => (lookup(messages, key) as string).trim().toLocaleLowerCase())
  expect(questions.every(Boolean)).toBe(true)
  expect(new Set(questions).size).toBe(questions.length)
})

it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('names the Astra record filter icon by its action, apart from the field question, in $locale', ({ messages }) => {
  const action = lookup(messages, 'chat.recordList.filterAction')
  expect(typeof action).toBe('string')
  expect(action as string).not.toMatch(/\?/)
  expect(action).not.toBe(lookup(messages, 'chat.recordList.filter'))
})

it('asks the pt-BR move destination without a gendered pronoun', () => {
  const question = lookup(ptBR, 'habits.moveParent.destinations') as string
  expect(question).toBe('Mover para|qual hábito?')
  expect(question).not.toMatch(/\b(ele|eles|ela|elas)\b/i)
})
