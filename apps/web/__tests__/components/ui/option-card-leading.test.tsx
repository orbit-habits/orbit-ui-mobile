import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OptionCard } from '@/components/ui/option-card'
import { OptionIcon } from '@/components/ui/option-icon'
import { Calendar } from '@/components/ui/icons'

afterEach(cleanup)

describe('a quick option with a leading icon', () => {
  it('renders the icon before the label, hidden from assistive technology, and keeps the accessible name exactly the label', () => {
    render(<OptionCard label="Hoje" leading={<OptionIcon icon={Calendar} />} onSelect={vi.fn()} />)
    const card = screen.getByRole('button', { name: 'Hoje' })
    const wrapper = card.querySelector('span[aria-hidden="true"]')
    expect(wrapper).not.toBeNull()
    expect(wrapper).toHaveClass('inline-flex', 'shrink-0')
    expect(wrapper!.querySelector('svg')).not.toBeNull()
    expect(card.firstElementChild).toBe(wrapper)
    expect(card).toHaveClass('gap-2.5')
  })

  it('draws the icon at 20px with a 1.75 stroke in a token colour', () => {
    render(<OptionCard label="Hoje" leading={<OptionIcon icon={Calendar} />} onSelect={vi.fn()} />)
    const svg = screen.getByRole('button', { name: 'Hoje' }).querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('20')
    expect(svg.getAttribute('height')).toBe('20')
    expect(svg.getAttribute('stroke-width')).toBe('1.75')
    expect(svg.getAttribute('stroke')).toMatch(/^var\(--/)
  })

  it('draws no wrapper and no gap when there is no leading icon', () => {
    render(<OptionCard label="Hoje" onSelect={vi.fn()} />)
    const card = screen.getByRole('button', { name: 'Hoje' })
    expect(card.querySelector('span[aria-hidden="true"]')).toBeNull()
    expect(card).not.toHaveClass('gap-2.5')
  })
})
