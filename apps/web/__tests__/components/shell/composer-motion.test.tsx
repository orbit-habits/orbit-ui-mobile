import { readFileSync } from 'node:fs'
import postcss, { type AtRule, type Node } from 'postcss'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ComposerProps, ComposerSuggestions } from '@orbit/shared/contracts/composer'
import { Composer } from '@/components/shell/composer'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const stylesheet = postcss.parse(readFileSync('app/globals.css', 'utf8'))
const kit = postcss.parse(readFileSync('app/kit.css', 'utf8'))
const words = { placeholder: 'Message', send: 'Send', clear: 'Clear', paste: 'Paste', nothingToPaste: 'Empty', actions: 'Actions', suggestionsLabel: 'Suggestions' }
const suggestions = ['Log your next habit', 'Move a habit to tonight', 'Review habit steps']
  .map((label, index) => ({ id: `chip-${index}`, label, onSelect: vi.fn() })) as unknown as ComposerSuggestions
const props: ComposerProps = { words, value: '', state: 'idle', suggestions, onChangeValue: vi.fn(), onSend: vi.fn() }

function chips() {
  return within(screen.getByRole('group', { name: words.suggestionsLabel })).getAllByRole('button')
}

function conditions(node: Node): string[] {
  const found: string[] = []
  for (let parent = node.parent; parent; parent = parent.parent) if (parent.type === 'atrule') found.push(`${(parent as AtRule).name} ${(parent as AtRule).params}`)
  return found
}

function scales(fragment: string) {
  const found: { value: string; conditions: string[] }[] = []
  stylesheet.walkRules((rule) => {
    if (rule.selectors.some((selector) => selector.includes(fragment))) rule.walkDecls('scale', (declaration) => { found.push({ value: `${declaration.value}${declaration.important ? ' !important' : ''}`, conditions: conditions(rule) }) })
  })
  return found
}

describe('web suggestion chip press motion', () => {
  it('dims a pressed suggestion to 0.6 at once, with no scale', () => {
    render(<Composer {...props} />)
    expect(chips()).toHaveLength(suggestions.length)
    for (const chip of chips()) {
      expect(chip.className.split(' ').filter((name) => name.includes('scale-[')), 'a suggestion never scales').toEqual([])
      expect(chip).toHaveClass('k-press')
    }
    const dims: string[] = []
    kit.walkRules((rule) => {
      if (rule.selectors.some((selector) => selector.startsWith('.k-press:not(.k-primary):active'))) rule.walkDecls('opacity', (declaration) => { dims.push(declaration.value) })
    })
    expect(dims).toEqual(['.6'])
  })

  it('keeps the select, and drops the scale under reduced motion', () => {
    render(<Composer {...props} />)
    const [chip] = chips()
    expect(chip!.className).not.toMatch(/(^|\s)(enabled:)?active:scale-/)
    expect(scales(':is(button, a, [role="button"], [role="radio"], [role="tab"]):active')).toEqual([{ value: 'none !important', conditions: ['media (prefers-reduced-motion: reduce)'] }])
    fireEvent.click(chip!)
    expect(suggestions[0]!.onSelect).toHaveBeenCalledOnce()
  })
})
