import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(process.cwd(), 'app/kit.css'), 'utf8')

function declared(selector: string, property: string): number {
  const rule = css.split('}').find((part) => part.split('{')[0]!.trim() === selector)
  const match = new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([\\d.]+)px`).exec(rule?.split('{')[1] ?? '')
  return match ? Number(match[1]) : 0
}

describe('the touch targets of the calendar are at least 44px', () => {
  it.each([
    ['.k-day', 'height'],
    ['.k-ib', 'width'],
    ['.k-ib', 'height'],
    ['.k-row', 'min-height'],
  ])('%s has a %s of 44px or more', (selector, property) => {
    expect(declared(selector, property)).toBeGreaterThanOrEqual(44)
  })

  it('lays the month grid in seven equal tracks', () => {
    expect(css).toMatch(/\.k-month\s*\{[^}]*grid-template-columns:\s*repeat\(7,\s*1fr\)/)
  })
})
