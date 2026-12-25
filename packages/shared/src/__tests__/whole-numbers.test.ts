import { describe, expect, it } from 'vitest'
import { keepNumbersWhole, lineParts } from '../utils/whole-numbers'

describe('the parts of a sentence that can go to the next line', () => {
  it.each([
    ['Correr 100 km', ['Correr', '100 km']],
    ['20 de fevereiro', ['20 de fevereiro']],
    ['February 20, 2027', ['February 20, 2027']],
    ['Ler 10 páginas por dia', ['Ler', '10 páginas', 'por', 'dia']],
    ['3 vezes por semana', ['3 vezes', 'por', 'semana']],
    ['Beber água', ['Beber', 'água']],
    ['100 supercalifragilisticos', ['100', 'supercalifragilisticos']],
  ])('%s', (text, parts) => {
    expect(lineParts(keepNumbersWhole(text)).map((part) => part.replaceAll('\u00a0', ' '))).toEqual(parts)
  })
})
