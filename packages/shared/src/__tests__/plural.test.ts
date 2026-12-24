import { IntlMessageFormat } from 'intl-messageformat'
import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { plural } from '../utils/plural'

describe('plural', () => {
  it('returns text without a pipe separator unchanged', () => {
    expect(plural('Há 5 minutos', 5)).toBe('Há 5 minutos')
  })

  it('picks singular or plural from two forms', () => {
    expect(plural('Há 1 minuto | Há 1 minutos', 1)).toBe('Há 1 minuto')
    expect(plural('Há 5 minuto | Há 5 minutos', 5)).toBe('Há 5 minutos')
  })

  it('picks zero, singular, or plural from three forms', () => {
    expect(plural('none | one | many', 0)).toBe('none')
    expect(plural('none | one | many', 1)).toBe('one')
    expect(plural('none | one | many', 7)).toBe('many')
  })

  it('selects the singular and plural day celebration copy in both locales', () => {
    expect(new IntlMessageFormat(en.celebration.day.line, 'en').format({ count: 1 })).toBe(
      'You did the habit for today.',
    )
    expect(new IntlMessageFormat(en.celebration.day.line, 'en').format({ count: 2 })).toBe(
      'You did all 2 habits for today.',
    )
    expect(new IntlMessageFormat(ptBR.celebration.day.line, 'pt-BR').format({ count: 1 })).toBe(
      'Você fez o hábito de hoje.',
    )
    expect(new IntlMessageFormat(ptBR.celebration.day.line, 'pt-BR').format({ count: 2 })).toBe(
      'Você fez os 2 hábitos de hoje.',
    )
  })
})
