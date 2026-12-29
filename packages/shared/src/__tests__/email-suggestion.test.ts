import { describe, expect, it } from 'vitest'
import { suggestEmailDomain } from '../utils/email'

describe('suggestEmailDomain', () => {
  it.each([
    ['maria@gmail.con', 'maria@gmail.com'],
    ['maria@gmial.com', 'maria@gmail.com'],
    ['maria@gmal.com', 'maria@gmail.com'],
    ['  Maria.Silva@Gmail.Con  ', 'Maria.Silva@gmail.com'],
    ['ana@hotmial.com', 'ana@hotmail.com'],
    ['ana@outlok.com', 'ana@outlook.com'],
    ['ana@yahoo.com.b', 'ana@yahoo.com.br'],
    ['ana@yaho.com', 'ana@yahoo.com'],
    ['ana@icloud.co', 'ana@icloud.com'],
    ['ana@uol.com.bt', 'ana@uol.com.br'],
    ['ana@terra.con.br', 'ana@terra.com.br'],
    ['ana@bol.com.vr', 'ana@bol.com.br'],
    ['ana@live.cmo', 'ana@live.com'],
  ])('offers %s as %s', (typed, offered) => {
    expect(suggestEmailDomain(typed)).toBe(offered)
  })

  it.each([
    'maria@gmail.com',
    'maria@GMAIL.COM',
    'ana@yahoo.com.br',
    'ana@uol.com.br',
    'ana@bol.com.br',
    'ana@empresa.com.br',
    'ana@orbit.test',
    'ana@protonmail.com',
    'ana@mail.com',
    'ana@ymail.com',
    'maria@gmailcom',
    'maria gmail.con',
    '',
  ])('offers nothing for %s', (typed) => {
    expect(suggestEmailDomain(typed)).toBeNull()
  })
})
