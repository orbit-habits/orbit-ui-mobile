import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OptionCard, OptionGroup } from '@/components/ui/option-card'

afterEach(cleanup)

describe('a proposed quick option', () => {
  it('stays one grid cell with its own card, announces the proposed label on a fieldset, and keeps its own name', () => {
    render(
      <OptionGroup label="Quando?">
        <OptionCard label="Hoje" onSelect={vi.fn()} />
        <OptionCard label="Todo dia" selected proposed={{ label: 'Sugestão' }} onSelect={vi.fn()} />
      </OptionGroup>,
    )
    const group = screen.getByRole('group', { name: 'Sugestão' })
    const card = screen.getByRole('button', { name: 'Todo dia' })
    expect(group.tagName).toBe('FIELDSET')
    expect(group).not.toHaveAttribute('role')
    expect(group).toContainElement(card)
    expect(group.parentElement).toBe(screen.getByRole('group', { name: 'Quando?' }))
    expect(card).toHaveAttribute('data-proposed')
    expect(card).toHaveAttribute('data-selected')
    expect(card).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Hoje' })).not.toHaveAttribute('data-proposed')
  })
})
