import { describe, it, expect } from 'vitest'
import { createTranslator } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { plural } from '@/lib/plural'

describe('plural', () => {
  it.each([
    { locale: 'en', messages: en, one: '1 step', other: '2 steps', diff: 'Date: from Not set to Monday', more: 'and 30 more' },
    { locale: 'pt-BR', messages: ptBR, one: '1 etapa', other: '2 etapas', diff: 'Data: de Não definido para segunda-feira', more: 'e mais 30' },
  ] as const)('renders preview and trace copy in $locale', ({ locale, messages, one, other, diff, more }) => {
    const t = createTranslator({ locale, messages })
    expect(t('chat.trace.steps', { count: 1 })).toBe(one)
    expect(t('chat.trace.steps', { count: 2 })).toBe(other)
    expect(t('chat.preview.diff', {
      field: locale === 'en' ? 'Date' : 'Data',
      old: locale === 'en' ? 'Not set' : 'Não definido',
      new: locale === 'en' ? 'Monday' : 'segunda-feira',
    })).toBe(diff)
    expect(t('chat.preview.more', { count: 30 })).toBe(more)
  })

  describe('two-form strings (singular | plural)', () => {
    it('returns singular when count is 1', () => {
      expect(plural('day | days', 1)).toBe('day')
    })

    it('returns plural when count is 0', () => {
      expect(plural('day | days', 0)).toBe('days')
    })

    it('returns plural when count is greater than 1', () => {
      expect(plural('day | days', 5)).toBe('days')
    })

    it('returns plural for negative counts', () => {
      expect(plural('item | items', -1)).toBe('items')
    })
  })

  describe('three-form strings (zero | singular | plural)', () => {
    it('returns zero form when count is 0', () => {
      expect(plural('no items | one item | many items', 0)).toBe('no items')
    })

    it('returns singular form when count is 1', () => {
      expect(plural('no items | one item | many items', 1)).toBe('one item')
    })

    it('returns plural form when count is greater than 1', () => {
      expect(plural('no items | one item | many items', 2)).toBe('many items')
    })

    it('returns plural form for large counts', () => {
      expect(plural('no items | one item | many items', 100)).toBe('many items')
    })
  })

  describe('non-plural strings', () => {
    it('returns original text when no pipe separator', () => {
      expect(plural('hello world', 1)).toBe('hello world')
    })

    it('returns original text for empty string', () => {
      expect(plural('', 0)).toBe('')
    })

    it('returns original text when pipe has no spaces around it', () => {
      expect(plural('a|b', 1)).toBe('a|b')
    })
  })

  describe('edge cases', () => {
    it('trims whitespace from forms', () => {
      expect(plural('  day  |  days  ', 1)).toBe('day')
      expect(plural('  day  |  days  ', 2)).toBe('days')
    })

    it('handles strings with more than 3 pipe-separated forms', () => {
      expect(plural('a | b | c | d', 1)).toBe('a | b | c | d')
    })
  })

  it.each([
    { locale: 'en', messages: en, count: 0, expected: 'Streak progress is calculated automatically, so it cannot be edited here.' },
    { locale: 'en', messages: en, count: 1, expected: 'It comes from the current streak of the linked habit, so it cannot be edited here.' },
    { locale: 'en', messages: en, count: 3, expected: 'It comes from the smallest current streak among the 3 linked habits, so it cannot be edited here.' },
    { locale: 'pt-BR', messages: ptBR, count: 0, expected: 'O progresso da sequência é calculado automaticamente, então não pode ser editado aqui.' },
    { locale: 'pt-BR', messages: ptBR, count: 1, expected: 'Vem da sequência atual do hábito ligado a esta meta, então não pode ser editado aqui.' },
    { locale: 'pt-BR', messages: ptBR, count: 3, expected: 'Vem da menor sequência atual entre os 3 hábitos ligados a esta meta, então não pode ser editado aqui.' },
  ] as const)('renders derived streak copy in $locale at count $count', ({ locale, messages, count, expected }) => {
    const t = createTranslator({ locale, messages })

    expect(plural(t('goals.detail.derivedStreak', { count }), count)).toBe(expected)
  })

  it.each([
    { locale: 'en', messages: en, expected: "Created 'Corrida'" },
    { locale: 'pt-BR', messages: ptBR, expected: "'Corrida' criado" },
  ] as const)('renders a quoted name in $locale through next-intl', ({ locale, messages, expected }) => {
    const t = createTranslator({ locale, messages })

    expect(t('habits.clarification.successCreated', { name: 'Corrida' })).toBe(expected)
  })
})

describe('native plural messages', () => {
  it.each([
    { locale: 'en', suffix: ['0 selected', '1 selected', '2 selected'], unit: ['days', 'day', 'days'], habit: ['no habits', 'one habit', '2 habits'], trial: ['0 trial days left', '1 trial day left', '2 trial days left'] },
    { locale: 'pt-BR', suffix: ['0 selecionados', '1 selecionado', '2 selecionados'], unit: ['dias', 'dia', 'dias'], habit: ['nenhum hábito', 'um hábito', '2 hábitos'], trial: ['Faltam 0 dias de teste', 'Falta 1 dia de teste', 'Faltam 2 dias de teste'] },
  ])('renders count, n and days selectors without a plural wrapper in $locale', ({ locale, suffix, unit, habit, trial }) => {
    const t = createTranslator({ locale, messages: locale === 'en' ? en : ptBR })
    for (const count of [0, 1, 2]) {
      expect(t('common.selected', { n: count })).toBe(suffix[count])
      expect(t('celebration.streak.unit', { count })).toBe(unit[count])
      expect(t('habits.count', { n: count })).toBe(habit[count])
      expect(t('upgrade.convert.trialDaysLeft', { days: count })).toBe(trial[count])
    }
  })
})
