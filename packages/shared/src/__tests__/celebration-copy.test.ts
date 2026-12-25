import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { IntlMessageFormat } from 'intl-messageformat'

describe('streak final fact grammar', () => {
  it.each([0, 1, 2, 1000])('keeps complete localized facts for %s', (count) => {
    expect(new IntlMessageFormat(en.streakDisplay.badge.tooltip, 'en').format({ count })).toBe(`${new Intl.NumberFormat('en').format(count)}-day streak`)
    expect(new IntlMessageFormat(ptBR.streakDisplay.badge.tooltip, 'pt-BR').format({ count })).toBe(`Sequência de ${new Intl.NumberFormat('pt-BR').format(count)} ${count === 1 ? 'dia' : 'dias'}`)
  })
})
