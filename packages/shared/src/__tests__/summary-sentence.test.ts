import { describe, expect, it } from 'vitest'
import { getSummaryFirstSentence } from '../utils/summary-sentence'

describe('summary sentence', () => {
  it.each([
    ['A walk is done. Reading is next.', 'A walk is done.'],
    ['Você caminhou hoje. Ainda dá para ler.', 'Você caminhou hoje.'],
    ['Você quer retomar? Vamos começar.', 'Você quer retomar?'],
    ['You finished 2.5 km. Keep going.', 'You finished 2.5 km.'],
    ['  One line without punctuation  ', 'One line without punctuation'],
    ['A walk is done… Reading is next.', 'A walk is done…'],
    ['“Vamos retomar.” Depois, leia.', '“Vamos retomar.”'],
    ['Quando estiver pronto, o próximo passo é Beber 2 litros de água.', 'Próximo passo: Beber 2 litros de água.'],
    ['When you are ready, your next step is Drink 2 liters of water.', 'Next step: Drink 2 liters of water.'],
    ['Quando estiver pronto, o próximo passo é Ler.', 'Quando estiver pronto, o próximo passo é Ler.'],
  ])('extracts the preview from %s', (summary, expected) => {
    expect(getSummaryFirstSentence(summary)).toBe(expected)
  })
})
