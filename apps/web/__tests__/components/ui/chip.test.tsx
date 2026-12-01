import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss, { type AtRule, type Node } from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Chip } from '@/components/ui/chip'

const LAYER_ORDER = ['theme', 'base', 'components', 'utilities']

function layerRank(node: Node): number {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'atrule' && (parent as AtRule).name === 'layer' && (parent as AtRule).nodes) {
      const rank = LAYER_ORDER.indexOf((parent as AtRule).params.trim())
      return rank >= 0 ? rank : LAYER_ORDER.length
    }
  }
  return LAYER_ORDER.length + 1
}

function matchesSelector(element: HTMLElement, selector: string): boolean {
  try {
    return element.matches(selector)
  } catch {
    return false
  }
}

function underReducedMotion(node: Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'atrule' && (parent as AtRule).name === 'media' && (parent as AtRule).params.includes('prefers-reduced-motion: reduce')) return true
  }
  return false
}

async function resolvePressedRules(element: HTMLElement) {
  const source = resolve(process.cwd(), 'app/globals.css')
  const css = `${readFileSync(source, 'utf8')}\n@source inline("${[...element.classList].join(' ')}");`
  const compiled = postcss.parse((await postcss([tailwind()]).process(css, { from: source })).css)
  const own: { rank: number; order: number; declarations: Map<string, string> }[] = []
  const before: { rank: number; order: number; declarations: Map<string, string> }[] = []
  let order = 0
  compiled.walkRules((rule) => {
    order += 1
    if (underReducedMotion(rule)) return
    const declarations = new Map<string, string>()
    rule.walkDecls((declaration) => { declarations.set(declaration.prop, declaration.value) })
    const rank = layerRank(rule)
    for (const raw of rule.selectors) {
      if (raw.includes(':focus-visible')) continue
      const base = raw.replaceAll('::before', '').replace(/:(?:active|hover)\b/g, '')
      if (matchesSelector(element, base || '*')) (raw.includes('::before') ? before : own).push({ rank, order, declarations })
    }
  })
  const merge = (entries: typeof own) => new Map(entries.sort((a, b) => a.rank - b.rank || a.order - b.order).flatMap((entry) => [...entry.declarations]))
  return { own: merge(own), before: merge(before) }
}

describe('Chip (web)', () => {
  it('renders a disabled chip as a disabled button that ignores a click', () => {
    const onClick = vi.fn()
    render(<Chip disabled onClick={onClick} ariaLabel="When, Today, Locked">Today</Chip>)
    const chip = screen.getByRole('button', { name: 'When, Today, Locked' })
    expect(chip).toBeDisabled()
    fireEvent.click(chip)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('renders a chip with no press as read-only text with no pressed fill, scale or focus stop', async () => {
    const { container, unmount } = render(<Chip ariaLabel="Track, Weekly">Weekly</Chip>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Track, Weekly')).toHaveClass('sr-only')
    expect(screen.getByText('Weekly')).toHaveAttribute('aria-hidden', 'true')
    const labelled = container.firstElementChild as HTMLElement
    expect(labelled.tagName).toBe('SPAN')
    expect(labelled).not.toHaveAttribute('tabindex')
    labelled.focus()
    expect(document.activeElement).not.toBe(labelled)
    const { own, before } = await resolvePressedRules(labelled)
    expect(own.get('scale')).toBe('none')
    expect(own.get('background')).toBe('var(--bg-elev)')
    expect(before.get('display')).toBe('none')
    unmount()
    const plain = render(<Chip>Weekly</Chip>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Weekly')).not.toHaveAttribute('aria-hidden')
    const unlabelled = plain.container.firstElementChild as HTMLElement
    expect(unlabelled).toHaveClass('cursor-default', 'scale-none', 'before:hidden')
  })

  it('keeps a whole chip label free of the nowrap clip', () => {
    const { rerender } = render(<Chip onClick={vi.fn()}>One time task</Chip>)
    expect(screen.getByRole('button')).not.toHaveClass('whitespace-normal')
    rerender(<Chip whole onClick={vi.fn()}>One time task</Chip>)
    expect(screen.getByRole('button')).toHaveClass('whitespace-normal')
  })
})
