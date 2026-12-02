import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOTS = [
  resolve(__dirname, '../../../../web/components'),
  resolve(__dirname, '../../../../web/app'),
  resolve(__dirname, '../../../components'),
  resolve(__dirname, '../../../app'),
]
const WRAPPED_OPTION_CARD = /<Proposed\b(?:[^>]|=>)*>\s*(?:\{[^}]*\}\s*)?<OptionCard\b/

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx$/.test(name) ? [path] : []
  })
}

describe('OptionCard owns the proposed state', () => {
  it('finds a Proposed element that wraps an OptionCard element', () => {
    expect(WRAPPED_OPTION_CARD.test('<Proposed proposed={a} scope="row" onX={() => 1}>\n  <OptionCard label="x" />\n</Proposed>')).toBe(true)
    expect(WRAPPED_OPTION_CARD.test('<Proposed proposed scope="row">\n  {list.length}\n  <OptionCard label="x" />')).toBe(true)
    expect(WRAPPED_OPTION_CARD.test('<Proposed proposed scope="field"><Input /></Proposed>\n<OptionCard label="x" />')).toBe(false)
  })

  it('has no Proposed element around an OptionCard in apps/web or apps/mobile, because the wrapper takes the grid cell and squeezes the card percentage width', () => {
    const files = ROOTS.flatMap(sources)
    expect(files.length).toBeGreaterThan(100)
    const hits = files.filter((file) => WRAPPED_OPTION_CARD.test(readFileSync(file, 'utf8')))
    expect(hits).toEqual([])
  })
})
