import { readFileSync } from 'node:fs'
import { fireEvent, render, screen } from '@testing-library/react'
import postcss from 'postcss'
import { expect, it } from 'vitest'
import { InputWatcher } from '@/components/shell/input-watcher'

const attributesOf = (element: Element) => element.getAttributeNames().map((name) => `${name}=${element.getAttribute(name)}`)

it('tells only the control with focus that a pointer came last, and leaves the root element as it is', () => {
  render(<><InputWatcher /><button type="button">Page</button><div data-flow-screen=""><button type="button">First</button><button type="button">Second</button></div></>)
  const root = attributesOf(document.documentElement)
  const [page, first, second] = ['Page', 'First', 'Second'].map((name) => screen.getByRole('button', { name })) as [HTMLElement, HTMLElement, HTMLElement]

  fireEvent.pointerDown(page)
  first.focus()
  expect(first).toHaveAttribute('data-pointer-focus')

  fireEvent.keyDown(first, { key: 'Tab' })
  expect(first).not.toHaveAttribute('data-pointer-focus')
  second.focus()
  expect(second).not.toHaveAttribute('data-pointer-focus')

  fireEvent.pointerDown(page)
  expect(second).toHaveAttribute('data-pointer-focus')
  page.focus()
  expect(page).not.toHaveAttribute('data-pointer-focus')
  expect(attributesOf(document.documentElement)).toEqual(root)
})

function compoundsOf(selector: string): string[] {
  const found = ['']
  let depth = 0
  for (const letter of selector) {
    if (letter === '(' || letter === '[') depth += 1
    if (letter === ')' || letter === ']') depth -= 1
    if (depth === 0 && /[\s>+~]/.test(letter)) { if (found.at(-1)) found.push('') } else found[found.length - 1] += letter
  }
  return found.filter(Boolean)
}

const COMMON = /^(?:\*|:|(?:a|button|input|div|span|i|svg)\b)/
const isCommon = (compound: string) => {
  const choices = /^:(?:is|where)\((.*)\)$/.exec(compound)?.[1]
  return choices ? postcss.list.comma(choices).some((choice) => COMMON.test(choice)) : COMMON.test(compound) && !/[.#[]/.test(compound)
}

it.each(['app/globals.css', 'app/kit.css', 'components/chat/chat.css'])('%s never lets a change high in the page restyle each control', (file) => {
  const wide: string[] = []
  postcss.parse(readFileSync(file, 'utf8')).walkRules((rule) => {
    for (const selector of rule.selectors) {
      const compounds = compoundsOf(selector)
      const above = compounds.slice(0, -1)
      if (isCommon(compounds.at(-1) ?? '') && above.some((compound) => /:has\(/.test(compound) || /^html\[/.test(compound))) wide.push(selector)
    }
  })
  expect(wide).toEqual([])
})

function withoutHas(compound: string): string {
  const at = compound.indexOf(':has(')
  if (at < 0) return compound
  let end = at + 5
  for (let depth = 1; depth > 0; end += 1) depth += compound[end] === '(' ? 1 : compound[end] === ')' ? -1 : 0
  return withoutHas(compound.slice(0, at) + compound.slice(end))
}

it.each(['app/globals.css', 'app/kit.css', 'components/chat/chat.css'])('%s never asks each block of the page what it holds', (file) => {
  const wide: string[] = []
  postcss.parse(readFileSync(file, 'utf8')).walkRules((rule) => {
    for (const selector of rule.selectors) if (compoundsOf(selector).some((compound) => compound.includes(':has(') && isCommon(withoutHas(compound) || '*'))) wide.push(selector)
  })
  expect(wide).toEqual([])
})
