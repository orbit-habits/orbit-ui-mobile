import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SHEETS = ['app/globals.css', 'app/kit.css', 'components/chat/chat.css']

function withoutArguments(selector: string): string {
  let depth = 0
  return [...selector].filter((letter) => {
    if (letter === ')') depth -= 1
    const kept = depth === 0
    if (letter === '(') depth += 1
    return kept
  }).join('')
}

function selectorsWithBareStar(css: string): string[] {
  return [...css.replaceAll(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{/g)]
    .map((match) => match[1]!.trim())
    .filter((selector) => selector.includes(':has('))
    .filter((selector) => /:has\)?.*[\s>+~]\*(?=$|[\s,:])/.test(withoutArguments(selector)))
}

describe('a menu that opens never restyles the whole page', () => {
  it.each(SHEETS)('%s joins no :has() with a bare star', (sheet) => {
    expect(selectorsWithBareStar(readFileSync(join(process.cwd(), sheet), 'utf8'))).toEqual([])
  })

  it('finds the rule that cost a restyle of every element', () => {
    expect(selectorsWithBareStar('#room:has([data-beside] .desk) > * { min-height: 0; }')).toHaveLength(1)
    expect(selectorsWithBareStar('#room:has(> *) > .desk { min-height: 0; }')).toEqual([])
  })
})
