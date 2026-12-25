import { describe, expect, it } from 'vitest'
import { isShortValue } from '../utils/short-value'

describe('isShortValue', () => {
  it.each(['na segunda', 'Google Agenda', 'nenhuma chave de API', 'on Wednesday'])('keeps %s together', (value) => {
    expect(isShortValue(value)).toBe(true)
  })

  it('lets a long personal name break with the text', () => {
    expect(isShortValue('Estudar espanhol com o caderno da escola')).toBe(false)
  })
})
