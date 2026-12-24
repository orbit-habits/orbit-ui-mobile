import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { Icon } from '@/components/ui/icon'
import { Lockup } from '@/components/ui/lockup'
import { LOCKUP_MARK_PATHS } from '@orbit/shared/contracts/brand'

describe('redesign primitives on web', () => {
  it.each([16, 20, 24] as const)('draws the small static face at %ipx with the moon as the only accent', (size) => {
    const { container } = render(<OrbitMascot size={size} />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('data-asset', 'orbit-mascot')
    expect(svg).toHaveAttribute('data-orbit-face', 'small')
    expect(svg).toHaveAttribute('data-orbit-loop', 'still')
    expect(svg).toHaveAttribute('width', String(size))
    expect(svg).toHaveAttribute('height', String(size * 0.75))
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('color', 'var(--fg-1)')
    expect(container.querySelectorAll('[data-part="eye"]')).toHaveLength(2)
    expect(container.querySelector('[data-part="moon"]')).toHaveAttribute('fill', 'var(--primary)')
    expect(container.querySelectorAll('[fill="var(--primary)"]')).toHaveLength(1)
  })

  it.each([48, 96, 128] as const)('draws the live rig at %ipx in the 7 by 5 box', (size) => {
    const { container } = render(<OrbitMascot size={size} still />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('data-orbit-face', 'rig')
    expect(svg).toHaveAttribute('data-orbit-state', 'parado')
    expect(svg).toHaveAttribute('viewBox', '-210 -150 420 300')
    expect(svg).toHaveAttribute('width', String(size))
    expect(svg).toHaveAttribute('height', String((size * 300) / 420))
    expect((22 / 420) * size).toBeGreaterThanOrEqual(2)
    expect(container.querySelectorAll('[fill="var(--primary)"]')).toHaveLength(1)
  })

  it.each(['parado', 'pensando', 'feliz', 'descansando'] as const)('exposes the %s state and draws two eyes', (state) => {
    const { container } = render(<OrbitMascot size={96} state={state} still />)
    expect(container.querySelector('svg')).toHaveAttribute('data-orbit-state', state)
    expect(container.querySelectorAll('[data-part="eye"]')).toHaveLength(2)
    const arcs = container.querySelectorAll('[data-part="eye"][stroke]')
    expect(arcs).toHaveLength(state === 'feliz' ? 2 : 0)
  })

  it('honours the color of the planet and the ring', () => {
    const { container } = render(<OrbitMascot size={16} color="#123456" />)
    expect(container.querySelector('svg')).toHaveAttribute('color', '#123456')
  })

  it('centres icons at the default size and makes accessibility deliberate', () => {
    const { container, rerender } = render(<Icon name="home" />)
    const decorative = container.querySelector('[data-icon="home"]')
    expect(decorative).toHaveAttribute('aria-hidden', 'true')
    expect(decorative).toHaveStyle({ display: 'inline-flex', height: '24px', width: '24px' })

    rerender(<Icon name="home" label="Home" />)
    expect(screen.getByRole('img', { name: 'Home' })).toBeInTheDocument()
  })

  it('renders the outlined lockup with fixed geometry and no text node', () => {
    const { container } = render(<Lockup />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('data-asset', 'orbit-lockup')
    expect(svg).toHaveAttribute('viewBox', '-0.000400046 0.000000000 89.395902732 17.742772815')
    expect(container.querySelector('text')).toBeNull()
  })

  it('paints the lockup moon with the accent and the rest of the mark with the foreground', () => {
    const { container } = render(<Lockup />)
    const accent = [...container.querySelectorAll('path')].filter((path) => path.getAttribute('fill') === 'var(--primary)')
    expect(accent.map((path) => path.getAttribute('d'))).toEqual([LOCKUP_MARK_PATHS.find((path) => path.part === 'moon')?.d])
    expect(container.querySelector('svg')).toHaveAttribute('color', 'var(--fg-1)')
  })
})
