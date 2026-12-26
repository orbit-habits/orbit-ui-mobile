import { readFileSync } from 'node:fs'
import postcss from 'postcss'
import { expect, it } from 'vitest'

it('leaves the root and the body as they are when the pointer enters the page', () => {
  const holders: string[] = []
  postcss.parse(readFileSync('app/globals.css', 'utf8')).walkDecls('--scrollbar-hover-repaint', ({ parent }) => {
    if (parent instanceof postcss.Rule) holders.push(...parent.selectors)
  })
  expect(holders).not.toEqual([])
  for (const selector of holders) for (const top of [document.documentElement, document.body]) expect(top.matches(selector.replaceAll(':hover', ''))).toBe(false)
})
